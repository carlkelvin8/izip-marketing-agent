# Tasks

Checkpoint: 2026-12-17. Phase 1 is built and runs locally. Nothing is deployed or pushed.

## Done

- [x] Schema with row level security, queue, schedules and cost ledger
- [x] Engine: plan, execute, evaluate, one round of fixes, checkpoints, budgets, approvals, emergency stop
- [x] OpenAI and Anthropic adapters (tested against recorded-style responses, not the live services)
- [x] Strategist and content agents, content checks
- [x] API, worker, local development stack
- [x] Web app, phone to desktop (light only; dark mode was removed)
- [x] Browser test of the main journey, against the development and production builds
- [x] CI definition, container files
- [x] Password reset with a 6-digit email code

## Not verified yet

- [ ] A real AI provider. No key was available, so output quality and true cost per task are unknown
- [ ] A real Supabase project: migration, `izip_app` login, JWKS tokens, email confirmation
- [ ] The container images. Docker did not start on the development machine. Their backend steps were rehearsed without it
- [x] The CI workflow. It has run green on GitHub (run 50021521677 on main)
- [ ] Screen reader use, load, and browsers other than Chromium

## Before the first real customer

- [ ] The wrong-code limit for password reset lives in each web server's memory. With more than one web instance, move it to a shared store
- [ ] Team invitations (roles work, but a second member can only be added in the database)
- [ ] Rate limits on the API in general. Today: 30 requests for work per hour and organization, plus Supabase's own limits
- [ ] Pass the visitor's address to Supabase Auth, which otherwise applies sign-in limits to the web server as one client
- [ ] Trial credit can be renewed by deleting an organization and creating another. Keep the count per person
- [ ] Privacy notice and data processing terms (Philippine Data Privacy Act), including the AI provider
- [ ] Backups with a tested restore, error tracking, alert when no worker reports in

## Later

- [ ] An approval whose job dies after five lost workers stays "approved" without a result. Mark it failed like runs are
- [ ] Semantic search (pgvector) next to keyword search
- [ ] PDF and image upload
- [ ] Workspaces below an organization, for agencies
- [ ] Admin screen for plans, the platform stop and support
- [ ] Gemini or open-weight model adapter
- [ ] Remove old finished jobs on a schedule
