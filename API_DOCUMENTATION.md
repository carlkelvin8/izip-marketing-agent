# API

Base path `/v1`, JSON in camelCase, `Authorization: Bearer <Supabase access token>`. In development the full schema is at
http://127.0.0.1:8000/docs; production does not publish it. The browser uses the same paths under `/api/v1` on the web
app, which adds the token.

**Errors** always look like this. `details` appears on validation errors.

```json
{ "error": { "code": "not_found", "message": "That content item was not found." } }
```

Codes by status: 401 no valid session, 403 role too low, 404 missing **or in an organization you are not in**, 409 not
possible in the current state, 413 over 1 MB, 422 invalid, 429 too many, 503 no AI provider.

**Lists** take `page` and `pageSize` and return `{ data, pagination: { page, pageSize, totalItems, totalPages } }`.

| Method and path | Role | What it does |
|---|---|---|
| GET `/me` | signed in | The person's organizations |
| POST `/orgs` | signed in | Create one, at most 3 per person |
| GET `/orgs/{org}` | viewer | Settings, usage, counts, AI and worker state |
| PATCH `/orgs/{org}` | admin | Name, time zone, freedom, spending limits |
| PUT `/orgs/{org}/pause` | manager | Emergency stop and resume |
| GET `/orgs/{org}/export` | admin | All data as JSON |
| DELETE `/orgs/{org}` | owner | Delete everything; the body must repeat the name |
| GET, PATCH `/orgs/{org}/profile` | viewer, manager | Business profile |
| GET, POST `/orgs/{org}/runs` | viewer, editor | List work; ask for work. Returns at once; read the run to follow it |
| GET, PATCH `/orgs/{org}/runs/{id}` | viewer, editor | Steps, results and cost; cancel |
| GET `/orgs/{org}/approvals` | viewer | Requests, filter by `status` |
| PATCH `/orgs/{org}/approvals/{id}` | manager | Approve or reject with a note |
| GET `/orgs/{org}/content` | viewer | Filter by `status`, `from`, `to` |
| PATCH `/orgs/{org}/content/{id}` | editor | Edit. Scheduling and marking as posted need manager |
| GET `/orgs/{org}/strategies` | viewer | Strategies, active first |
| GET, POST `/orgs/{org}/memories` | viewer, editor | Up to 1,000 |
| PATCH, DELETE `/orgs/{org}/memories/{id}` | editor | Correct or delete |
| GET, POST `/orgs/{org}/documents` | viewer, editor | Text up to 200,000 characters, up to 200 documents |
| DELETE `/orgs/{org}/documents/{id}` | editor | Delete |
| GET, PATCH `/orgs/{org}/schedules[/{kind}]` | viewer, manager | Routines |
| GET `/orgs/{org}/activity`, `/usage` | viewer | Audit log; AI usage of the last 30 days |
| GET `/health`, `/health/ready` | public, no `/v1` | Process alive; database reachable |

**Asking for work safely.** Send an `Idempotency-Key` header with `POST /runs`. Repeating it returns the first run with
200 instead of 201. The same key with another objective is refused with 422. Limit: 30 per hour and organization.

**Content status.** A draft can be scheduled, posted or archived. A scheduled item can also go back to draft, and an
archived one can only become a draft. Posted is final, because it is a record of what went out. When an editor changes the text of a scheduled item, it returns to draft.
