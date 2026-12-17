# ADR 4: Sessions stay in the web server

Accepted, 2026-12-17

**Context.** The usual Supabase setup keeps tokens where browser scripts can read them.

**Decision.** The Next.js server keeps them in `httpOnly` cookies and forwards calls to the API. The API accepts only
bearer tokens.

**Why.** A script injected into a page cannot steal a session. The API needs no cookies, cross-origin rules or public
address, and later clients such as a mobile app can use it directly.

**Not chosen.** `@supabase/ssr` in the browser: official, but its cookies are readable by scripts.

**Consequences.** Every call takes one extra hop inside the server network. Changes need a same-origin check, which the
proxy does in one place.
