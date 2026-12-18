# Password Reset Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user reset a forgotten password with a 6-digit code sent by email, then sign in.

**Architecture:**
- The browser talks only to our Next.js route `api/auth/[action]`, which calls Supabase Auth's `/recover`,
  `/verify`, `PUT /user` and `/logout?scope=others`.
- A small in-memory guard in the web server limits wrong codes per email.
- The local stand-in for Supabase gets the same endpoints and writes each code to a dev outbox file instead of
  sending mail.

**Tech Stack:** Next.js 16 route handlers, vitest; FastAPI and psycopg for the local auth server, pytest; Playwright
journey.

**Spec:** `docs/superpowers/specs/2026-12-18-password-reset-design.md`

## Global Constraints

- The code is 6 digits. A code expires after 1 hour and works once. A new code replaces the old one.
- Wrong-code limit: 5 per email. A new send clears the count.
- Resend cooldown in the page: 60 seconds.
- New password: at least 8 characters, at most 200. Email: at most 254 characters.
- Copy, exact:
  - after sending: "If that email has an account, we sent a 6-digit code."
  - wrong or expired code: "That code is wrong or has expired. Ask for a new one."
  - too many tries: "Too many wrong codes. Ask for a new one."
- Every POST passes `isSameOrigin` first. Errors use `problem(status, code, message)`.
- `recover` never reveals whether an account exists. It reports only a rate limit (429) and an outage (503).
- No commits without the user's go-ahead. The commit steps below run only once they say so.

## Review Focus

- Email typed with different case or spaces in send and reset: it must be the same account (`trim().toLowerCase()` in
  both routes). Owner: Task 2.
- A code with spaces, such as "123 456", pasted from the email: strip spaces before checking. Owner: Task 2.
- Unknown email in `reset`: the same "wrong or expired" message, never "no such account". Owner: Task 1 (dev server
  answers like an expired code) and Task 2.
- Auth service down during `reset` after the code was verified but before the password changed: answer 503, save no
  session. Owner: Task 2.
- Reset while another browser is signed in: that browser's refresh token stops working. Owner: Task 1.

---

### Task 1: Local auth server: recovery endpoints

**Files:**
- Modify: `backend/dev/bootstrap.sql` (add table `auth.dev_recovery_codes`)
- Modify: `backend/dev/auth_server.py`
- Modify: `backend/dev/run.py` (set `IZIP_DEV_OUTBOX` to `DATA / "outbox.txt"`)
- Test: `backend/tests/test_dev_auth.py`

**Interfaces:**
- Produces, Supabase-compatible:
  - `POST /recover {email}` → 200 `{}` always.
  - `POST /verify {type: "recovery", email, token}` → 200 session (same shape as `/token`), or 403
    `error_code: "otp_expired"`.
  - `PUT /user {password}` with Bearer → 200 `{id, email}`; 422 `weak_password` under 8; 401 `bad_jwt`.
  - `POST /logout?scope=others` with Bearer → 204. It deletes the user's refresh tokens except the ones issued to this
    session.
- `create_auth_app(admin_dsn, secret, issuer, outbox: Path | None = None)`. Each code is appended to the outbox as
  `"{email} {code}\n"` and printed to stdout.
- Table `auth.dev_recovery_codes(user_id uuid primary key references auth.users on delete cascade, code_hash text not
  null, expires_at timestamptz not null)`.
- Session identity: add `"session_id"` to the access token claims, and store it on `auth.dev_refresh_tokens` (column
  `session_id uuid`). A refreshed session keeps its `session_id`. `scope=others` keeps rows with the caller's
  `session_id`.

- [ ] **Step 1: Write the failing tests**
  - `test_recovery_code_resets_the_password_once`:
    - sign up; `/recover`; read the code from the outbox (`tmp_path`).
    - `/verify` with the wrong code → 403; with the right code → 200.
    - `PUT /user` with the new password → 200.
    - the old password → 400; the new one → 200.
    - the same code again → 403.
  - `test_recovery_code_expires_and_is_replaced`:
    - the first code stops working after a second `/recover`.
    - after `update auth.dev_recovery_codes set expires_at = now() - interval '1 second'`, the code → 403.
  - `test_unknown_email_looks_like_a_sent_code`: `/recover` → 200 and nothing in the outbox; `/verify` → 403.
  - `test_logout_others_keeps_this_session`:
    - two sign-ins, A and B. `/logout?scope=others` with A's token.
    - A's refresh token works; B's → 400.
  - `test_short_new_password_is_refused`: `PUT /user` with "short" → 422.
- [ ] **Step 2: Run** `cd backend && .venv/Scripts/python -m pytest tests/test_dev_auth.py -q`. Expected: the new
  tests fail (404 or a missing outbox).
- [ ] **Step 3: Implement** the endpoints and the table.
  - Codes: `f"{secrets.randbelow(10**6):06d}"`, stored as `_digest(code)`, upsert on `user_id`.
  - Checking a code: `delete ... where user_id = ... and code_hash = ... and expires_at > now() returning user_id`, so
    it works once.
- [ ] **Step 4: Run** the same command. Expected: all pass, including the existing tests.
- [ ] **Step 5: Commit** (after the user's go-ahead): `feat(dev): add password recovery codes to the local auth server`.

### Task 2: Web routes `recover` and `reset`, with the wrong-code guard

**Files:**
- Create: `web/src/lib/server/code-guard.ts`
- Modify: `web/src/app/api/auth/[action]/route.ts`
- Test: `web/tests/code-guard.test.ts`, `web/tests/reset-route.test.ts`

**Interfaces:**
- Consumes the Task 1 endpoints and `callAuth`, `saveSession`, `problem` and `isSameOrigin` from
  `@/lib/server/auth`.
- `callAuth` gains an optional `method: "POST" | "PUT" = "POST"` fourth parameter.
- `code-guard.ts`:
  - `MAX_WRONG_CODES = 5`
  - `isLockedOut(email: string): boolean`
  - `noteWrongCode(email: string): void`
  - `forgetCodes(email: string): void`
  - Entries expire after 1 hour.
- `POST /api/auth/recover {email}` → 200 `{ sent: true }`; 422 for a bad email; 429 for
  `over_email_send_rate_limit`; 503 for an outage. Calls `forgetCodes`.
- `POST /api/auth/reset {email, code, password}` → 200 `{ ok: true }` and the session cookies; 422 for a bad body;
  400 `invalid_code`; 429 `too_many_codes`; 503 for an outage.
  - Order: guard → `/verify` → `PUT /user` → `/logout?scope=others` (a failure here is ignored) → `saveSession` →
    `forgetCodes`.
  - The code must match `/^\d{6}$/` after removing spaces.

- [ ] **Step 1: Write the failing tests**
  - `code-guard`:
    - locked after 5 `noteWrongCode` calls and not before.
    - `forgetCodes` unlocks.
    - emails are separate.
  - `reset-route`:
    - Setup: `vi.mock("next/headers")` with a cookie jar; stub `fetch` with a router on the URL path.
    - a wrong code (verify 403) → 400 with the exact wrong-code copy, and no cookie set.
    - the 6th try is answered 429 with the exact "too many" copy, without calling fetch.
    - the right code → 200, `PUT /user` called with the new password and Bearer, cookies set.
    - " Ana@Example.test " and "123 456" are sent to `/verify` as "ana@example.test" and "123456".
    - `PUT /user` fails 503 after verify → 503, no cookie.
    - `recover` with an unknown email (upstream 200) → 200 `{sent: true}`.
    - cross-site → 403.
- [ ] **Step 2: Run** `cd web && npx vitest run`. Expected: the new tests fail.
- [ ] **Step 3: Implement** `code-guard.ts` and the two branches in the route. Add
  `otp_expired: "That code is wrong or has expired. Ask for a new one."` to `MESSAGES`, mapped to status 400.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit -p . && npx eslint .`. Expected: all pass.
- [ ] **Step 5: Commit** (after the user's go-ahead): `feat(web): reset a forgotten password with an emailed code`.

### Task 3: The `/forgot` page and the sign-in link

**Files:**
- Create: `web/src/app/forgot/page.tsx` (same session redirect as `login/page.tsx`)
- Create: `web/src/components/reset-form.tsx`
- Modify: `web/src/components/auth-page.tsx`: add `mode: "forgot"` to `COPY`:
  - title "Reset password"
  - lede "We will email you a 6-digit code."
  - pitch as in login
  - other `["Remembered it?", "/login", "Sign in"]`
  - render `ResetForm` for `forgot`.
- Modify: `web/src/components/auth-form.tsx`: on login, a "Forgot password?" link to `/forgot`, placed under the
  password field and styled like `.switch a`.
- Styles: reuse `auth.module.css` `.panel`, `.control`, `.secret`, `.rule` and `.submit`; add only what step 2 needs.

**Interfaces:**
- Consumes `POST api/auth/recover` and `api/auth/reset` through `send` and `useAction` from `@/lib/api`, `leaveTo("/app")`
  on success, and `Field`, `Button`, `ErrorNote` and `Notice` from `./ui`.
- Step 1: an Email field and the button "Send code".
- Step 2:
  - Fields: "Code" (`inputMode="numeric"`, `autoComplete="one-time-code"`, `maxLength={7}`) and "New password" (Show
    button, 8-character rule). The labels are exact, for the journey.
  - The button is "Set new password". The email stays shown with a "Use another email" button.
  - "Send a new code" is disabled for 60 seconds with a visible count.
  - After a send, the `Notice` shows the exact sent copy.

- [ ] **Step 1: Write the journey step first** in `web/e2e/flow.py`, after the register step signs out (or in a new
  browser context):
  - go to `/login` and click "Forgot password?".
  - fill Email and click "Send code"; expect the sent copy.
  - read the last line for this email from `backend/.pgdata/outbox.txt`.
  - fill a wrong Code and a New password, and click "Set new password"; expect the wrong-code copy.
  - fill the right Code; expect the URL to match `/app`.
  - sign out, then sign in with the new password. `shot(page, "02b-forgot")` at step 2.
- [ ] **Step 2: Run** `python web/e2e/flow.py` against the running stack. Expected: fails at "Forgot password?".
- [ ] **Step 3: Implement** the page, the form and the link.
- [ ] **Step 4: Run** the journey again, plus the layout script at 320, 390, 1024 and 1440 wide. Expected: 0 problems
  and no sideways scroll.
- [ ] **Step 5: Commit** (after the user's go-ahead): `feat(web): add the forgot password page`.

### Task 4: Documentation and backlog

**Files:**
- Modify: `DEPLOYMENT.md`, in the Auth step:
  - Reset Password email template body uses `{{ .Token }}`, for example "Your Izip code is {{ .Token }}. It expires in
    1 hour."
  - Email OTP length 6, expiry 3600 seconds.
- Modify: `TASKS.md`:
  - move "Password reset" to Done.
  - add under "Before the first real customer": "The wrong-code limit lives in each web server's memory. With more than
    one web instance, move it to a shared store".
  - mark the CI line verified.
- Modify: `API_DOCUMENTATION.md`, if it lists the auth routes: add `recover` and `reset`.

- [ ] **Step 1: Edit** the three files.
- [ ] **Step 2: Run** `cd web && npx prettier --check .` and the full suites: backend pytest, web
  `npm test && npm run typecheck && npm run lint`, and the journey. Expected: all green.
- [ ] **Step 3: Commit** (after the user's go-ahead): `docs: describe password reset setup and update the backlog`.
