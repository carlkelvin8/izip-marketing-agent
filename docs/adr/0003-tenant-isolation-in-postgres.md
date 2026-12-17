# ADR 3: Tenant separation in Postgres

Accepted, 2026-12-17

**Context.** One forgotten `where org_id = ...` must not leak a customer's data.

**Decision.** A private schema, row level security on every tenant table, and a login role without rights that takes a
narrow role for one transaction at a time.

**Why.** A mistake in a query then returns nothing instead of another tenant's rows. The private schema keeps the Supabase
Data API out, so there is only one way in.

**Not chosen.** Checks only in the API: simpler, one mistake from a leak. A database per tenant: strongest, but too
expensive at these prices. The Data API from the browser: less code, but limits and approvals need a server.

**Consequences.** Every new table needs policies; a test fails without them. All access goes through `Database`.
