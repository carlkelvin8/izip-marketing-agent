# Password reset with a 6-digit code

Approved 2026-12-18.

## Why

A user who forgets their password cannot get back in today. Someone has to change the database by hand.
TASKS.md lists it as needed before the first real customer.

## Goals

- A user resets their own password from the sign-in page, using a 6-digit code sent by email.
- The code can be read on one device and typed on another.
- After the reset, the user is signed in and every other session of theirs is signed out.

Non-goals: a reset link, and changing the password while signed in (a later Settings item).

Anti-goals: the page must not reveal which emails have accounts, and the code must not be guessable.

## Approaches

- **Link in the email.** One click. Fails when email scanners open the link first, unless the token is checked only on
  submit. It only works on the device where the email is opened.
- **6-digit code (chosen by the user).** Works across devices. One more step to type.

## Design

- `/forgot`, in the sign-in page's style (Design C). The sign-in form gets a "Forgot password?" link.
  - Step 1: the user enters an email and presses "Send code". The answer is always "If that email has an account, we
    sent a 6-digit code."
  - Step 2, on the same page: the code and a new password (Show button, 8-character rule).
    "Send a new code" waits 60 seconds between sends.
  - A wrong or expired code shows "That code is wrong or has expired. Ask for a new one."
- Web server routes, next to login and register, with the same same-origin check and error shape:
  - `POST /api/auth/recover {email}` calls Supabase `POST /recover`. It answers 200 whether or not the account exists.
    Only a rate limit or an outage is reported.
  - `POST /api/auth/reset {email, code, password}`:
    1. `POST /verify {type: "recovery", email, token}` returns a session.
    2. `PUT /user {password}` with that session.
    3. `POST /logout?scope=others` signs out every other session.
    4. The session is saved in the httpOnly cookies.
- Guess limit: 5 wrong codes per email, then a new code is required (a new send clears the count).
  - It is kept in the web server's memory. Supabase limits code checks per client address, and every request comes
    from our one server.
  - With several web instances, each keeps its own count. That is recorded in TASKS.md.
- Local auth server (`backend/dev/auth_server.py`):
  - Adds `/recover`, `/verify`, `PUT /user` and `/logout?scope=others`.
  - Codes are stored hashed, expire after 1 hour and work once. A new code replaces the old one.
  - With no mail server, it prints the code to its log.
- Supabase setup in DEPLOYMENT.md: a Reset Password email template that shows `{{ .Token }}` instead of a link, and an
  email OTP length of 6.

## Left to the builder

The exact wording of helper text, and the layout of step 2 within Design C.
