# Working on Izip Marketing Agent

Read [TASKS.md](TASKS.md) first: it holds the current state and the backlog. Update it when you finish something.

## Commands

| Where | Command |
|---|---|
| `backend` | `.venv/Scripts/python -m dev.run`, then `pytest -q`, `ruff check .`, `ruff format .`, `mypy` (all through `.venv`) |
| `web` | `npm run dev` (port 3100), `npm test`, `npm run typecheck`, `npm run lint`, `npx prettier --write .` |
| both running | `python web/e2e/flow.py [screenshot folder]`, with a Python that has Playwright |

Do not run `npm run build` while `npm run dev` runs: they share `.next`.

## Rules that keep the product safe

- Every tenant table has `org_id`, row level security and composite foreign keys. Tests check all tables.
- Database work goes through `Database.as_user`, `as_agent` or `system`. Never open a connection another way.
- A tool's effect and the run's checkpoint commit in one transaction. A tool must not call the outside world inside it;
  external actions need their own outbox step (see AGENT_ENGINE.md).
- Permission comes from `policy.decide`, never from a model. Give every new tool the honest risk level.
- Text from people, documents or the web reaches a model only through `untrusted.wrap`.
- A model without a row in `app.model_prices` is refused. Do not add a fallback price.
- The browser never gets tokens or keys. It calls `/api/v1/...` on the web app.
- Never show private model reasoning. Show plans, actions, results and short rationales.
- No invented numbers or fake integrations, in the product or in these documents.
- Migrations are append-only once deployed.

## Design

The calendar is a capiz shell window: square panes that light up amber when something is planned (`Lattice`). Amber means
planned or needs attention, lagoon blue means action, red only stop or delete. One typeface (Schibsted Grotesk), small
corners, no shadows, gradients or emoji. Colours are tokens in `web/src/app/globals.css` with a light and dark value;
use them, not raw colours. Plain words from the user's point of view ("Stop the agent", not "pause automation").

## Next.js

`web/AGENTS.md` is written by Next.js itself. This version differs from older ones: read `web/node_modules/next/dist/docs`
before changing framework code.
