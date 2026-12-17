# Database

Source of truth: [supabase/migrations](supabase/migrations). Everything is in the private schema `app`, which must not be
added to the exposed schemas of the Supabase Data API.

| Table | Holds |
|---|---|
| `organizations`, `memberships`, `brand_profiles` | Tenant, people with roles, business profile |
| `agent_runs`, `agent_steps` | One request with its checkpoint, and the visible log of what happened |
| `approvals` | Exact action waiting for, or decided by, a person |
| `strategies`, `content_items` | Results. `content_items.version` rises when the text changes |
| `memories`, `documents`, `document_chunks` | What the agent knows, with keyword search |
| `llm_calls` | Cost ledger: reserved, then settled, per model call |
| `jobs`, `schedules`, `worker_heartbeats` | Queue, routines, worker health |
| `audit_log` | Who did what. Insert only |
| `plans`, `model_prices`, `platform_settings` | Configuration, changed in SQL without a release |

## Roles

The backend logs in as `izip_app`, which owns nothing and can do nothing until it takes one role for one transaction:

| Role | Used for | Sees |
|---|---|---|
| `izip_user` | API requests | Organizations the person belongs to, by role |
| `izip_agent` | Agent steps | Only the organization of the current job |
| `izip_system` | Queue | No tables, only the queue functions |

Not even an owner can change the plan, and an agent cannot change its limits or approve itself. Functions marked
`security definer` have an empty search path and check the caller themselves.

## Conventions

- Money is an integer in millionths of a US dollar (`*_micros`). Peso prices are in centavos.
- Times are `timestamptz`; the organization's time zone is applied when planning and showing.
- Child tables point at `(org_id, id)`, so a row cannot refer to a parent in another organization.
- Deleting an organization deletes all its data.

## Everyday operations

```sql
update app.plans set monthly_price_centavos = 109900 where code = 'starter';
update app.organizations set plan_code = 'starter' where id = '...';
insert into app.memberships (org_id, user_id, role) values ('...', '...', 'editor');
```
