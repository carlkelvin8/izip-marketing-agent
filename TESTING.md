# Testing

| Layer | Command | What it proves |
|---|---|---|
| Backend | `cd backend && .venv/Scripts/python -m pytest -q` | Isolation, permissions, engine, budgets, queue, API and provider adapters, on a real Postgres that the tests start themselves |
| Static | `ruff check .`, `ruff format --check .`, `mypy` | Style, security rules, types |
| Web | `cd web && npm test`, `npm run typecheck`, `npm run lint` | Session handling, time zones, types, accessibility rules |
| Journey | `python web/e2e/flow.py [folder]` | A real browser: sign up, onboarding, work, approve, reject, edit, calendar, strategy, memory, settings, stop, phone size, sign out, forgot password, tenant separation. Fails on console errors and sideways scrolling |

For the journey, start the backend (`python -m dev.run`) and the web app on port 3100 first. It needs
`pip install playwright` and `playwright install chromium`. Run it against the production build too, because the content
security policy is stricter there:

```
cd web && npm run build && cp -r .next/static .next/standalone/.next/ && cp -r public .next/standalone/
cd .next/standalone
API_URL=http://127.0.0.1:8000 AUTH_URL=http://127.0.0.1:9999 HOSTNAME=localhost PORT=3100 node server.js
```

## Limits of these tests

- Provider adapters are tested against prepared HTTP answers. Nothing here calls a paid service.
- The quality of generated text is not tested. Before the pilot, collect 20 to 30 real requests and have a person judge
  the results per model and language.
- There is no load test and no automatic accessibility scan.

## Rule

A bug fix starts with a test that fails because of the bug.
