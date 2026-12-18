# Deployment

Nothing is deployed yet, and the steps below have not been run against a real Supabase project. Do them on a staging
project first.

## 1. Supabase

1. Create a project in the region nearest to the users.
2. Apply the migration: `supabase link --project-ref <ref>`, then `supabase db push`.
3. Give the backend its login, with a long random password:
   `alter role izip_app with login password '...';`
4. Check that `app` is **not** listed under exposed schemas in the Data API settings.
5. In Auth: use asymmetric signing keys, require email confirmation, set the site URL, set up your own mail server, turn on
   leaked password protection, and review the rate limits.
   Password reset sends a 6-digit code. Set the Reset Password email template body to use `{{ .Token }}`, for example
   "Your Izip code is {{ .Token }}. It expires in 1 hour." Set the email OTP length to 6 and its expiry to 3600 seconds.

Never run `backend/dev/bootstrap.sql` there.

## 2. Settings

Copy [.env.example](.env.example) to `.env` on the server or use the host's secret store. The AI key belongs to the worker
only. For a pooled connection the user name is `izip_app.<project ref>`.

## 3. Processes

| Process | Image | Command | Public |
|---|---|---|---|
| web | `web/` | default | yes, behind HTTPS |
| api | `backend/` | default | no |
| worker | `backend/` | `python -m worker.main` | no |

On one server: `docker compose up -d --build`, with a proxy such as Caddy for HTTPS in front of port 3000. Sign-in cookies
need HTTPS. Set the proxy to pass the original `Host` header.

Run one worker at first. It must run all the time, so a host that sleeps idle services does not suit it.

## 4. Check

- `/health/ready` on the API answers 200.
- Create an account, confirm it, finish onboarding. The app warns on every page if no worker is reporting.
- Ask for one post with low limits. Compare the recorded cost with the provider's own dashboard.
- Press "Stop the agent" and confirm that new work waits.

## Updates and rollback

Apply migrations first, then the API and worker, then the web app. Write migrations so the previous version still works;
then rolling back means starting the previous image. Never edit a migration that has run. Restore data from a Supabase
backup, and practise that once before the first customer.

To refresh `backend/constraints.txt`: update the environment, run all tests, then
`pip freeze --exclude-editable > constraints.txt`.

## Watch

Failed jobs: `select * from app.jobs where status = 'dead';`. Waiting work: queued jobs older than ten minutes. Cost: sum
of `app.llm_calls.cost_micros` per day. To stop everything: `update app.platform_settings set halted = true;`
