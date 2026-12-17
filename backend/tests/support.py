"""Test doubles. The only thing faked is the AI provider's network call."""

import json
import uuid
from collections.abc import Callable
from typing import Any

from pydantic import BaseModel

from izip_engine.llm import LLMReply, LLMRequest, ToolCall, Turn, Usage
from izip_engine.runner import AgentSpec, Runner, Team
from izip_engine.tools import Registry, Risk, Target, Tool, ToolContext, ToolError

MODELS = {"light": "gpt-6-luna", "standard": "gpt-6.1-terra", "deep": "gpt-6.2-sol"}


class ScriptedProvider:
    """Replays queued replies in order and keeps every request it was sent."""

    name = "scripted"

    def __init__(self, *script: Any) -> None:
        self.script = list(script)
        self.requests: list[LLMRequest] = []

    def complete(self, request: LLMRequest, model: str) -> LLMReply:
        self.requests.append(request)
        assert self.script, f"unexpected extra call: {request.purpose}"
        item = self.script.pop(0)
        if isinstance(item, Callable):  # type: ignore[arg-type]
            item = item(request)
        if isinstance(item, Exception):
            raise item
        return item


def usage(**kw: int) -> Usage:
    return Usage(**{"input_tokens": 1000, "output_tokens": 100, **kw})


def data(payload: dict[str, Any], **kw: int) -> LLMReply:
    return LLMReply(turn=Turn(role="assistant", text=json.dumps(payload)), usage=usage(**kw), stop="end", data=payload)


def plan(*tasks: tuple[str, str], reply: str = "On it.", remember: list[str] | None = None) -> LLMReply:
    return data(
        {
            "reply": reply,
            "rationale": "because",
            "remember": remember or [],
            "tasks": [{"agent": a, "objective": o} for a, o in tasks],
        }
    )


def says(text: str) -> LLMReply:
    return LLMReply(turn=Turn(role="assistant", text=text), usage=usage(), stop="end")


def calls(*items: tuple[str, dict[str, Any]]) -> LLMReply:
    tool_calls = [ToolCall(id=f"c{uuid.uuid4().hex[:6]}", name=n, args=a) for n, a in items]
    return LLMReply(turn=Turn(role="assistant", calls=tool_calls), usage=usage(), stop="tools")


def verdict(
    met: bool = True,
    summary: str = "Done.",
    fixes: list[tuple[str, str]] | None = None,
    learnings: list[str] | None = None,
) -> LLMReply:
    return data(
        {
            "objective_met": met,
            "summary": summary,
            "issues": [],
            "learnings": learnings or [],
            "fixes": [{"agent": a, "objective": o} for a, o in fixes or []],
        }
    )


class Note(BaseModel):
    text: str


def _note(ctx: ToolContext, args: Note) -> str:
    if args.text == "bad":
        raise ToolError("That note is not allowed.")
    ctx.tx.execute(
        "insert into app.memories (org_id, run_id, kind, content, source) values (%s,%s,'learning',%s,'agent')",
        (ctx.org_id, ctx.run_id, args.text),
    )
    if args.text == "crash":
        raise RuntimeError("secret internals")
    return f"noted {args.text}"


def toy_team() -> Team:
    """A team with nothing to do with marketing: the engine must not care."""
    describe = lambda ctx, args: Target(title=f"Note: {args.text}")  # noqa: E731
    registry = Registry(
        [
            Tool("note", "Write a note", Note, Risk.DRAFT, _note, describe),
            Tool("remember", "Remember something", Note, Risk.LOW, _note, describe),
            Tool("publish", "Publish a note", Note, Risk.HIGH, _note, describe),
            Tool("pay", "Pay for a note", Note, Risk.CRITICAL, _note, describe),
        ]
    )
    agents = [
        AgentSpec("writer", "Writes notes", "standard", "You write.", ("note", "publish", "pay")),
        AgentSpec("reader", "Reads notes", "light", "You read.", ()),
    ]
    return Team(agents=agents, tools=registry, observe=lambda tx, org, objective: "CONTEXT", product="a test product")


def make_runner(db: Any, *script: Any, **kw: Any) -> tuple[Runner, ScriptedProvider]:
    provider = ScriptedProvider(*script)
    return Runner(db, provider, MODELS, kw.pop("team", None) or toy_team(), **kw), provider


def new_run(admin: Any, org: uuid.UUID, objective: str = "Do it", budget: int = 250_000) -> uuid.UUID:
    run = admin.execute(
        "insert into app.agent_runs (org_id, trigger, objective, budget_micros) values (%s,'user',%s,%s) returning id",
        (org, objective, budget),
    ).fetchone()["id"]
    admin.execute("insert into app.jobs (org_id, kind, ref_id) values (%s,'run',%s)", (org, run))
    return run


def drive(runner: Runner, org: uuid.UUID, run: uuid.UUID, limit: int = 60) -> str:
    for _ in range(limit):
        outcome = runner.step(org, run)
        if outcome != "continue":
            return outcome
    raise AssertionError("the run never ended")


def get_run(admin: Any, run: uuid.UUID) -> dict[str, Any]:
    return admin.execute("select * from app.agent_runs where id = %s", (run,)).fetchone()


def notes(admin: Any, org: uuid.UUID) -> list[str]:
    return [
        r["content"]
        for r in admin.execute(
            "select content from app.memories where org_id = %s order by created_at", (org,)
        ).fetchall()
    ]
