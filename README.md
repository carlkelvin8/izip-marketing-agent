# Izip Marketing Agent

Your marketing team. Powered by intelligence. By Izipcore.

A multi-tenant web app where a business describes itself once, then asks AI agents for marketing strategy and content.
The agents plan, write and propose dates. People approve what matters, and spending limits are enforced in code.

**Status: Phase 1 (core MVP), not deployed.** It does not post to social accounts, buy ads or read statistics.
See [TASKS.md](TASKS.md) for what is done, missing and unverified.

## Run it locally

Needs Python 3.12+ and Node 22+. No Docker, accounts or keys.

```
cd backend
python -m venv .venv
.venv/Scripts/pip install -e ".[dev]" -c constraints.txt     # macOS and Linux: .venv/bin/pip
.venv/Scripts/python -m dev.run
```

In a second terminal:

```
cd web
npm ci
npm run dev
```

Open http://localhost:3100 and create an account with any address and a password.

This starts a real Postgres (data in `backend/.pgdata`), a local sign-in service, the API and the worker. The AI is
**simulated**: every step runs for real, but the texts are canned and labelled. To use a real provider, set
`IZIP_LLM_PROVIDER` and its key in the environment before `python -m dev.run`. That costs money and sends the business
profile to that provider.

Without a mail server, password reset codes are written to `backend/.pgdata/outbox.txt` (one `email code` line each) and
printed in the sign-in service's log.

## Layout

| Folder | What is in it |
|---|---|
| `backend/izip_engine` | Reusable agent engine: runs, checkpoints, budgets, approvals, AI providers. Knows nothing about marketing |
| `backend/marketing` | The marketing team: agents, tools, context, content checks |
| `backend/api` | HTTP API (FastAPI) |
| `backend/worker` | Background worker and schedules |
| `backend/dev` | Local database, sign-in and simulated AI. Never shipped |
| `web` | Next.js app, which also keeps the session and forwards API calls |
| `supabase/migrations` | Database schema, security rules and queue |

## Documents

[Architecture](ARCHITECTURE.md) · [Product](PRODUCT_REQUIREMENTS.md) · [Roadmap](DEVELOPMENT_ROADMAP.md) ·
[Tasks](TASKS.md) · [Agent engine](AGENT_ENGINE.md) · [Database](DATABASE_SCHEMA.md) · [API](API_DOCUMENTATION.md) ·
[Security](SECURITY.md) · [Testing](TESTING.md) · [Deployment](DEPLOYMENT.md) · [Costs](COST_MODEL.md) ·
[Decisions](docs/adr)
