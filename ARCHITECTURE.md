# Architecture

```
Browser ──cookie──> Next.js ──bearer token──> FastAPI ──> Postgres <── Worker ──> OpenAI or Anthropic
                       │                                  (data, queue,
                       └──sign in──> Supabase Auth         schedules, ledger)
```

Three processes and one database. There is no Redis, message broker or agent framework ([ADR 1](docs/adr/0001-postgres-as-queue.md),
[ADR 2](docs/adr/0002-own-bounded-engine.md)).

| Part | Job | Scales by |
|---|---|---|
| Web | Pages, session cookies, same-origin check, forwards API calls | More copies; see the refresh note below |
| API | Checks token and role, validates, reads and writes, queues work. Never calls a model | More copies |
| Worker | Runs agent steps, carries out approved actions, fires schedules | More copies; the queue hands each job to one |
| Postgres | The only state. Enforces tenant separation itself | Bigger instance |

## What happens when someone asks for work

1. The API stores an `agent_runs` row and a `jobs` row in one transaction and answers at once.
2. A worker claims the job with a 10 minute lease (`for update skip locked`).
3. Each step: read state, reserve the worst possible cost, call the model **outside** any transaction, then commit actions
   and the new checkpoint **together**. Details in [AGENT_ENGINE.md](AGENT_ENGINE.md).
4. Risky actions become `approvals` rows. A person's decision queues a job that carries out exactly the stored input.
5. The page polls while work is live. There is no websocket.

If a worker dies, its lease expires and another continues from the last checkpoint.

## Tenancy

An organization is one business. People belong to it as viewer, editor, manager, admin or owner. Separation is enforced
twice: the API checks the role, and Postgres row level security checks again with the identity set for that one
transaction. Workers get only the organization of the job they hold.

## Known limits

- Web copies share one refresh per token only within a process. With several copies two requests arriving at the same
  moment may both refresh; Supabase's reuse interval normally covers this.
- Polling costs one small request every few seconds per open page.
- A worker runs one job at a time. Run more copies for more throughput. One organization can hold at most two at once.
- Search is keyword search, so it misses synonyms.
