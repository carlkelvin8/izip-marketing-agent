# Security

## What is protected

Business plans and customer knowledge of each tenant, sessions, AI keys, and the money that AI calls cost.

| Threat | Protection |
|---|---|
| One tenant reads or changes another's data | Role check in the API, row level security in Postgres, composite foreign keys. Foreign ids answer 404 |
| Stolen session through a script | Tokens only in `httpOnly`, `Secure`, `SameSite=Lax` cookies; content security policy with a nonce per page |
| Another site acts for a signed-in person | Every change must come from the same origin (`Sec-Fetch-Site`, or `Origin`) |
| Forged token | Signature, issuer, audience and expiry are checked; the allowed algorithms come from configuration |
| Text in a document or web page gives the agent orders | It is wrapped and marked as data. This lowers the risk but cannot remove it, so what an agent **may do** is decided in code |
| Agent acts beyond its permission | Tool list per agent, risk rules, approvals with the exact input, no right to approve or raise limits |
| Runaway cost | Worst case reserved before each call, four limits, hard step limits, stop buttons |
| Leaked keys | Only the worker gets the AI key. Settings are secret types that do not print. Nothing secret reaches the browser |
| Harmful output in the page | React escapes everything; there is no raw HTML. Links are limited to http and https |
| Hidden changes | Insert-only activity log |

## Deliberate choices

- Production refuses to start with simulated AI. The local sign-in service refuses to run outside development.
- The API hides its schema in production and answers errors without internals.
- Passwords are handled by Supabase Auth only.

## Known gaps

See "Before the first real customer" in [TASKS.md](TASKS.md). The ones that matter most: no general API rate limit, sign-in
limits that see the web server as one client, and no privacy documents. An access token stays valid until it expires
(one hour by default in Supabase), even after sign-out elsewhere.

Content is sent to the configured AI provider. Read its data terms before using real customer information.

## Reporting a problem

Tell Izipcore privately, not in a public issue. An address for this still has to be chosen.

## Checks

`ruff` with its security rules, `pip-audit`, `npm audit`, and the isolation, permission and injection tests run in CI. Also
turn on secret scanning in the GitHub repository. No outside penetration test has been done.
