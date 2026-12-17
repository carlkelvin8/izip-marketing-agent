"""The Izip agent engine: observe, understand, plan, execute, evaluate, improve.

A run is a small state machine stored in Postgres. Each call to step() makes at most one
model call and then commits, in ONE transaction, the actions the model asked for together
with the new checkpoint. A crash therefore never repeats or loses an action: the next
worker continues from the last commit. Every loop in here has a fixed upper bound.

The engine knows nothing about marketing. A product supplies a Team.
"""

import json
import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Literal
from uuid import UUID

from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field, ValidationError

from .budget import Budget, BudgetExceeded
from .db import Database, Tx
from .llm import LLMReply, LLMRequest, Provider, ProviderError, Tier, ToolCall, ToolResult, Turn
from .policy import decide
from .tools import Registry, ToolContext, ToolError
from .untrusted import RULE, wrap

log = logging.getLogger("izip.engine")

Outcome = Literal["continue", "finished", "paused", "lost"]
SUPERVISOR = "supervisor"
MEMORY_TOOL = "remember"
MAX_TASKS = 4
MAX_FIXES = 2
MAX_CALLS_PER_TURN = 10
MAX_NOTES = 5


@dataclass(frozen=True)
class AgentSpec:
    name: str
    role: str
    tier: Tier
    system: str
    tools: tuple[str, ...]


@dataclass(frozen=True)
class Team:
    agents: Sequence[AgentSpec]
    tools: Registry  # must contain a "remember" tool taking {"text": str}
    observe: Callable[[Tx, UUID, str], str]
    product: str

    def agent(self, name: str) -> AgentSpec | None:
        return next((a for a in self.agents if a.name == name), None)


# ---------------------------------------------------------------- what the supervisor returns
class PlannedTask(BaseModel):
    agent: str = Field(description="Name of one available agent")
    objective: str = Field(description="One self-contained instruction with everything the agent needs to know")


class Plan(BaseModel):
    reply: str = Field(
        description="What to tell the person now, in their language. The full answer if no tasks are needed"
    )
    rationale: str = Field(description="One or two sentences on why this plan, shown to the person")
    remember: list[str] = Field(description="Lasting facts or preferences the person just stated. Usually empty")
    tasks: list[PlannedTask] = Field(description="Empty when the reply alone answers the request")


class Evaluation(BaseModel):
    objective_met: bool
    summary: str = Field(description="What was really done, for the person, based only on recorded actions")
    issues: list[str]
    fixes: list[PlannedTask] = Field(
        description="Only work that would close a real gap. Empty when the objective is met"
    )
    learnings: list[str] = Field(description="Short lessons worth keeping for future work. Usually empty")


# ---------------------------------------------------------------- what is checkpointed
class Task(BaseModel):
    agent: str
    objective: str
    turns: list[Turn] = Field(default_factory=list)
    turns_used: int = 0
    outcome: str | None = None


class RunState(BaseModel):
    phase: Literal["understand", "execute", "evaluate"] = "understand"
    tasks: list[Task] = Field(default_factory=list)
    revised: bool = False
    objective_met: bool | None = None

    def current(self) -> Task | None:
        return next((t for t in self.tasks if t.outcome is None), None)


class _Lost(Exception):
    """Another worker moved this run on while we waited for the model."""


class Runner:
    def __init__(
        self,
        db: Database,
        provider: Provider,
        models: dict[str, str],
        team: Team,
        *,
        max_steps: int = 40,
        max_turns: int = 10,
    ) -> None:
        self.db = db
        self.provider = provider
        self.models = models
        self.team = team
        self.max_steps = max_steps
        self.max_turns = max_turns
        self.budget = Budget(db)

    # ------------------------------------------------------------ one step
    def step(self, org_id: UUID, run_id: UUID) -> Outcome:
        with self.db.as_agent(org_id) as tx:
            run = tx.execute(
                """select r.*, o.automation_paused, (select halted from app.platform_settings) as halted
                   from app.agent_runs r join app.organizations o on o.id = r.org_id where r.id = %s""",
                (run_id,),
            ).fetchone()
            if run is None or run["status"] not in ("queued", "running"):
                return "finished"
            if run["cancel_requested"]:
                self._close(tx, run_id, "cancelled")
                return "finished"
            if run["automation_paused"] or run["halted"]:
                return "paused"
            if run["checkpoint"] >= self.max_steps:
                self._close(tx, run_id, "failed", "step_limit", "This run reached its step limit and was stopped.")
                return "finished"
            if run["status"] == "queued":
                tx.execute("update app.agent_runs set status = 'running', started_at = now() where id = %s", (run_id,))
            state = RunState.model_validate(run["state"])
            request = self._request(tx, org_id, run, state)

        try:
            reply = self._call(org_id, run_id, request)
        except BudgetExceeded as error:
            return self.fail(org_id, run_id, "budget_exceeded", str(error))
        except ProviderError as error:
            if error.retryable:
                raise
            log.warning("run %s: provider rejected the request: %s", run_id, error)
            return self.fail(
                org_id, run_id, "provider_error", "The AI provider rejected this request. Nothing more was done."
            )

        try:
            with self.db.as_agent(org_id) as tx:
                moved = tx.execute(
                    """update app.agent_runs set checkpoint = checkpoint + 1
                       where id = %s and checkpoint = %s and status = 'running' returning id""",
                    (run_id, run["checkpoint"]),
                ).fetchone()
                if moved is None:
                    raise _Lost
                apply = {
                    "understand": self._after_plan,
                    "execute": self._after_turn,
                    "evaluate": self._after_evaluation,
                }
                done = apply[state.phase](tx, org_id, run_id, state, reply)
                tx.execute(
                    "update app.agent_runs set state = %s where id = %s", (Jsonb(state.model_dump(mode="json")), run_id)
                )
                if done is not None:
                    self._close(tx, run_id, "succeeded", reply=done)
        except _Lost:
            return "lost"
        except ProviderError as error:  # the answer itself was unusable
            if error.retryable:
                raise
            return self.fail(
                org_id, run_id, "provider_error", "The AI model declined this request. Nothing more was done."
            )
        return "finished" if done is not None else "continue"

    def fail(self, org_id: UUID, run_id: UUID, code: str, message: str) -> Outcome:
        with self.db.as_agent(org_id) as tx:
            self._close(tx, run_id, "failed", code, message)
        return "finished"

    def _close(
        self,
        tx: Tx,
        run_id: UUID,
        status: str,
        code: str | None = None,
        message: str | None = None,
        reply: str | None = None,
    ) -> None:
        tx.execute(
            """update app.agent_runs set status = %s, error_code = %s, error_message = %s, reply = coalesce(%s, reply),
               finished_at = now() where id = %s and status in ('queued', 'running')""",
            (status, code, message, reply, run_id),
        )

    def _call(self, org_id: UUID, run_id: UUID, request: LLMRequest) -> LLMReply:
        call_id, price = self.budget.reserve(org_id, run_id, request, self.models[request.tier])
        try:
            reply = self.provider.complete(request, self.models[request.tier])
        except ProviderError as error:
            self.budget.fail(org_id, call_id, maybe_billed=error.maybe_billed)
            raise
        except Exception:
            self.budget.fail(org_id, call_id, maybe_billed=True)
            raise
        self.budget.settle(org_id, call_id, price, reply.usage)
        return reply

    # ------------------------------------------------------------ building requests
    def _request(self, tx: Tx, org_id: UUID, run: dict[str, Any], state: RunState) -> LLMRequest:
        if state.phase == "understand":
            agents = "\n".join(f"- {a.name}: {a.role}" for a in self.team.agents)
            context = self.team.observe(tx, org_id, run["objective"])
            origin = "a person in this business" if run["trigger"] == "user" else "an automatic schedule"
            return LLMRequest(
                agent=SUPERVISOR,
                purpose="plan",
                tier="standard",
                output_model=Plan,
                max_output_tokens=4000,
                system=(
                    f"You supervise the agents of {self.team.product}.\nAvailable agents:\n{agents}\n\n"
                    f"Plan at most {MAX_TASKS} tasks, run one after another; a later task sees earlier results. Prefer one "
                    "task with a clear objective over several overlapping ones. If the request is a question, small talk or "
                    "impossible with these agents, return no tasks and answer in reply. Say plainly what you cannot do. "
                    "Never claim that something has been done: at this point nothing has.\n" + RULE
                ),
                turns=[Turn(role="user", text=f"{context}\n\nRequest from {origin}:\n{run['objective']}")],
            )

        task = state.current()
        if state.phase == "execute" and task is not None:
            spec = self.team.agent(task.agent)
            assert spec  # noqa: S101 - _tasks() only keeps known agents
            if not task.turns:
                earlier = "\n".join(f"- {t.agent}: {t.outcome}" for t in state.tasks if t.outcome)
                text = self.team.observe(tx, org_id, run["objective"])
                if earlier:
                    text += "\n\n" + wrap("results of earlier tasks", earlier)
                text += f"\n\nOverall request: {run['objective']}\n\nYour task: {task.objective}"
                task.turns.append(Turn(role="user", text=text))
            return LLMRequest(
                agent=spec.name,
                purpose="execute",
                tier=spec.tier,
                turns=task.turns,
                system=(
                    f"{spec.system}\n\nYou work for {self.team.product}. Act through your tools; text alone changes nothing. "
                    "Some actions are held for a person's approval. That is normal: do not retry them, and report them as "
                    "waiting, not done. When the task is complete, or cannot be, stop calling tools and reply with a short "
                    f"factual account of what you did.\n{RULE}"
                ),
                tools=[self.team.tools[name].spec() for name in spec.tools],
            )

        steps = tx.execute(
            """select agent, tool, title, ok, detail->>'result' as result from app.agent_steps
               where run_id = %s and kind = 'tool' order by seq""",
            (run["id"],),
        ).fetchall()
        actions = "\n".join(
            f"- [{'ok' if s['ok'] else 'FAILED'}] {s['agent']} {s['tool']}: {s['title']}. {s['result']}" for s in steps
        )
        accounts = "\n".join(f"- {t.agent}: {t.outcome}" for t in state.tasks)
        return LLMRequest(
            agent=SUPERVISOR,
            purpose="evaluate",
            tier="light",
            output_model=Evaluation,
            max_output_tokens=4000,
            system=(
                f"You check the work of the agents of {self.team.product}. Judge only by the recorded actions, which the "
                "system wrote. The agents' own accounts may be wrong. Never describe something as done, published or "
                "scheduled unless a recorded action shows it; actions waiting for approval are not done, and waiting does "
                f"not mean the objective failed.\nAgents: {', '.join(a.name for a in self.team.agents)}.\n{RULE}"
            ),
            turns=[
                Turn(
                    role="user",
                    text=(
                        f"Objective:\n{run['objective']}\n\nRecorded actions:\n{wrap('action log', actions or 'none')}\n\n"
                        f"Agents' accounts:\n{wrap('agent accounts', accounts)}"
                    ),
                )
            ],
        )

    # ------------------------------------------------------------ applying replies
    def _parse[M: BaseModel](self, model: type[M], reply: LLMReply) -> M:
        try:
            if reply.data is None:
                raise ValueError(f"no structured output (stopped: {reply.stop})")
            return model.model_validate(reply.data)
        except (ValidationError, ValueError) as error:
            raise ProviderError(f"unusable {model.__name__}: {error}", retryable=reply.stop != "refusal") from None

    def _tasks(self, planned: list[PlannedTask], limit: int) -> list[Task]:
        known = [t for t in planned if self.team.agent(t.agent) and t.objective.strip()]
        return [Task(agent=t.agent, objective=t.objective) for t in known[:limit]]

    def _after_plan(self, tx: Tx, org_id: UUID, run_id: UUID, state: RunState, reply: LLMReply) -> str | None:
        plan = self._parse(Plan, reply)
        state.tasks = self._tasks(plan.tasks, MAX_TASKS)
        self._log(
            tx,
            org_id,
            run_id,
            SUPERVISOR,
            "plan",
            plan.rationale or "Planned the work",
            {"tasks": [{"agent": t.agent, "objective": t.objective} for t in state.tasks]},
        )
        self._remember(tx, org_id, run_id, plan.remember)
        if not state.tasks:
            return plan.reply
        state.phase = "execute"
        tx.execute("update app.agent_runs set reply = %s where id = %s", (plan.reply, run_id))
        return None

    def _after_turn(self, tx: Tx, org_id: UUID, run_id: UUID, state: RunState, reply: LLMReply) -> None:
        task = state.current()
        assert task  # noqa: S101
        spec = self.team.agent(task.agent)
        assert spec  # noqa: S101
        task.turns.append(reply.turn)
        task.turns_used += 1
        ok = True
        if reply.turn.calls and reply.stop == "tools":
            results = [
                self._tool(tx, org_id, run_id, spec.name, spec.tools, call, over=i >= MAX_CALLS_PER_TURN)
                for i, call in enumerate(reply.turn.calls)
            ]
            task.turns.append(Turn(role="tool", results=results))
            if task.turns_used < self.max_turns:
                return
            task.outcome, ok = "Stopped at the turn limit before saying the task was finished.", False
        elif reply.stop == "refusal":
            task.outcome, ok = "The AI model declined this task.", False
        elif reply.stop == "length":
            task.outcome, ok = "The answer was cut off at the length limit.", False
        else:
            task.outcome = reply.turn.text.strip() or "Finished without a comment."
        task.turns = []  # the steps keep the record; a finished task does not need its transcript
        self._log(tx, org_id, run_id, spec.name, "result", task.outcome[:2000], {"objective": task.objective}, ok=ok)
        if state.current() is None:
            state.phase = "evaluate"

    def _after_evaluation(self, tx: Tx, org_id: UUID, run_id: UUID, state: RunState, reply: LLMReply) -> str | None:
        result = self._parse(Evaluation, reply)
        state.objective_met = result.objective_met
        self._log(
            tx,
            org_id,
            run_id,
            SUPERVISOR,
            "evaluation",
            result.summary,
            {"objectiveMet": result.objective_met, "issues": result.issues[:10]},
            ok=result.objective_met,
        )
        self._remember(tx, org_id, run_id, result.learnings)
        fixes = [] if result.objective_met or state.revised else self._tasks(result.fixes, MAX_FIXES)
        if not fixes:
            return result.summary
        state.revised = True
        state.tasks += fixes
        state.phase = "execute"
        return None

    # ------------------------------------------------------------ actions
    def _remember(self, tx: Tx, org_id: UUID, run_id: UUID, notes: list[str]) -> None:
        for note in notes[:MAX_NOTES]:
            self._tool(
                tx, org_id, run_id, SUPERVISOR, (MEMORY_TOOL,), ToolCall(id="m", name=MEMORY_TOOL, args={"text": note})
            )

    def _tool(
        self,
        tx: Tx,
        org_id: UUID,
        run_id: UUID,
        agent: str,
        allowed: tuple[str, ...],
        call: ToolCall,
        over: bool = False,
    ) -> ToolResult:
        title, ok = call.name[:80], True
        status = "done"
        try:
            tool = self.team.tools.get(call.name) if call.name in allowed else None
            if tool is None:
                raise ToolError("This tool is not available to you.")
            if over:
                raise ToolError(f"At most {MAX_CALLS_PER_TURN} actions are allowed at once. Send this one again.")
            args = tool.parse(call.args)
            ctx = ToolContext(tx, org_id, run_id, agent)
            with tx.transaction():  # a savepoint: a failed action leaves nothing behind
                target = tool.describe(ctx, args)
                title = target.title
                org = tx.execute(
                    "select autonomy_mode, auto_actions from app.organizations where id = %s", (org_id,)
                ).fetchone()
                assert org  # noqa: S101
                if decide(org["autonomy_mode"], tool.risk, tool.name, org["auto_actions"]) == "run":
                    text = tool.run(ctx, args)
                else:
                    status = "waiting"
                    text = "Sent to a person for approval. It has NOT happened yet."
                    stored = Jsonb(args.model_dump(mode="json"))
                    tx.execute(
                        """insert into app.approvals (org_id, run_id, agent, tool, args, risk, title, target_id, target_version)
                           select %s, %s, %s, %s, %s, %s, %s, %s, %s where not exists (
                             select 1 from app.approvals where org_id = %s and tool = %s and args = %s and status = 'pending')""",
                        (
                            org_id,
                            run_id,
                            agent,
                            tool.name,
                            stored,
                            tool.risk.value,
                            target.title,
                            target.id,
                            target.version,
                            org_id,
                            tool.name,
                            stored,
                        ),
                    )
        except ToolError as error:
            text, ok, status = str(error), False, "failed"
        except Exception:
            log.exception("run %s: tool %s crashed", run_id, call.name)
            text, ok, status = "This action failed because of an internal error.", False, "failed"
        self._log(
            tx, org_id, run_id, agent, "tool", title, {"result": text, "status": status}, tool=call.name[:80], ok=ok
        )
        return ToolResult(call_id=call.id, content=text, ok=ok)

    def execute_approval(self, org_id: UUID, approval_id: UUID) -> None:
        """Carry out exactly what a person approved, at most once."""
        with self.db.as_agent(org_id) as tx:
            row = tx.execute(
                "select * from app.approvals where id = %s and status = 'approved' for update", (approval_id,)
            ).fetchone()
            if row is None:
                return
            status, result = "executed", ""
            try:
                tool = self.team.tools.get(row["tool"])
                if tool is None:
                    raise ToolError("This action is no longer supported.")
                args = tool.parse(row["args"])
                ctx = ToolContext(tx, org_id, row["run_id"], row["agent"])
                with tx.transaction():
                    if tool.describe(ctx, args).version != row["target_version"]:
                        status, result = "superseded", "It was edited after the approval, so nothing was done."
                    else:
                        result = tool.run(ctx, args)
            except ToolError as error:
                status, result = "failed", str(error)
            except Exception:
                log.exception("approval %s crashed", approval_id)
                status, result = "failed", "This action failed because of an internal error."
            tx.execute("update app.approvals set status = %s, result = %s where id = %s", (status, result, approval_id))
            tx.execute(
                """insert into app.audit_log (org_id, actor_type, actor_id, action, target_id, detail)
                   values (%s, 'agent', %s, %s, %s, %s)""",
                (
                    org_id,
                    row["agent"],
                    f"approval.{status}",
                    approval_id,
                    Jsonb({"tool": row["tool"], "title": row["title"]}),
                ),
            )

    def _log(
        self,
        tx: Tx,
        org_id: UUID,
        run_id: UUID,
        agent: str,
        kind: str,
        title: str,
        detail: dict[str, Any],
        tool: str | None = None,
        ok: bool = True,
    ) -> None:
        tx.execute(
            """insert into app.agent_steps (org_id, run_id, seq, agent, kind, tool, title, detail, ok)
               values (%s, %s, (select coalesce(max(seq), 0) + 1 from app.agent_steps where run_id = %s), %s, %s, %s, %s, %s, %s)""",
            (org_id, run_id, run_id, agent, kind, tool, title, Jsonb(detail), ok),
        )
        log.info(json.dumps({"run": str(run_id), "agent": agent, "kind": kind, "tool": tool, "ok": ok}))
