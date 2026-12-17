# ADR 1: Postgres as the queue

Accepted, 2026-12-17

**Context.** Agent work takes minutes and must survive restarts. The brief suggested Redis and Celery.

**Decision.** Jobs are rows, claimed with `for update skip locked` and a lease. Schedules are rows too.

**Why.** A request and its job commit together, so neither can exist alone. There is one system less to run, pay for, back
up and secure. The expected load is far below what one Postgres handles.

**Not chosen.** Redis with Celery: fast, but needs an outbox to avoid lost jobs. Hosted workflow services: good features,
but a monthly cost and tenant data in one more place.

**Consequences.** Workers poll every two seconds. Finished rows need cleaning up later. Reconsider at hundreds of jobs per
second, or if polling shows up in database load.
