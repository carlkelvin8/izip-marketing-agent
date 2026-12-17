# Agent engine

`backend/izip_engine` runs agents for any product. A product supplies a `Team`: agents, tools and an `observe` function that
describes the customer. Marketing is in `backend/marketing/team.py`.

## One run

```
understand ──> execute (task 1..4, each up to 10 turns) ──> evaluate ──> finished
     │                         ^                               │
     └── question answered     └──── one round, max 2 fixes ───┘
```

| Phase | Who | Model tier |
|---|---|---|
| Understand | Supervisor returns a reply, a short rationale and tasks | standard |
| Execute, strategy | Strategist | deep |
| Execute, content | Content writer | standard |
| Evaluate | Supervisor judges the recorded actions, not the agents' claims | light |

Lessons go through the `remember` tool and follow the same permission rules.

## Hard limits

40 steps per run, 4 tasks, 10 turns per task, 10 actions per turn, one round of 2 fixes, 5 notes, 5 attempts per job. Plus
the money limits in [COST_MODEL.md](COST_MODEL.md).

## Why nothing happens twice

`Runner.step` makes at most one model call, outside any transaction. It then raises the checkpoint from the number it
read and applies all actions in the same transaction. If another worker was faster, the number no longer matches and
everything is discarded. After a crash, the model call may be paid twice, but no action is repeated.

This holds because today's tools only write to this database. **A tool that reaches the outside world needs an outbox:**
write the intent here, carry it out in a separate job with the provider's idempotency key, then record the result.

## Permissions

| Risk | Examples | Ask always | Ask when risky | Act within limits |
|---|---|---|---|---|
| Draft | draft, search, propose strategy | runs | runs | runs |
| Low | remember | asks | runs | runs |
| Medium | schedule, activate strategy | asks | asks | runs if ticked |
| High | publish (none yet) | asks | asks | runs if ticked |
| Critical | spend money (none yet) | asks | asks | asks |

An approval stores the exact input. Editing the content it refers to cancels it. Each is carried out once.

## Stopping

- **Organization:** the stop button. Takes effect before the next step; work waits and continues after resuming.
  Approvals that a person decides still go through, because a person is acting.
- **One run:** cancel on its page.
- **Everything:** `update app.platform_settings set halted = true;`

## Failures

Timeouts, 429 and 5xx answers are retried with growing delays. Refusals and bad requests end the run with a plain
message. A crash inside a tool is rolled back and reported to the agent without internals.

## Adding a tool or agent

1. Write a Pydantic input model and a function `(ctx, args) -> str` that uses only `ctx`'s transaction.
2. Register it in `TOOLS` with an honest risk and a title that says what will happen.
3. Add its name to the agents that may use it. Others are refused in code.
4. Test that it works, refuses bad input and cannot touch another organization.
