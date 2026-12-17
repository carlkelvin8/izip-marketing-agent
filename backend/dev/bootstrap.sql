-- Local and CI only. Creates the few Supabase objects the migrations rely on,
-- so they also run on a plain Postgres server. Never run this on Supabase.
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  encrypted_password text,
  email_confirmed_at timestamptz default now(),
  created_at timestamptz not null default now()
);
create table if not exists auth.dev_refresh_tokens (
  token_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null
);
