# ADR 2: A small engine of our own

Accepted, 2026-12-17

**Context.** The product depends on limits, approvals, checkpoints and cost control. Frameworks such as LangGraph offer
parts of this.

**Decision.** About 1,000 lines of our own code: a fixed state machine, one model call per step, provider adapters.

**Why.** The guarantee that matters is that an action, its approval, its log entry and the checkpoint commit in one
Postgres transaction under the tenant's role. A framework with its own checkpoint store cannot give that. Limits are plain
code that tests can prove.

**Not chosen.** LangGraph: mature, but separate persistence and a large surface. Agents hosted by an AI provider: less
code, but tied to one provider, and approvals and budgets would live outside our database.

**Consequences.** We maintain it. Tasks run one after another, not in parallel.
