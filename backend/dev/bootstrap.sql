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
-- Supabase keeps this column too; the local /recover uses it for the 60 second send limit.
alter table auth.users add column if not exists recovery_sent_at timestamptz;
create table if not exists auth.dev_refresh_tokens (
  token_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null
);
alter table auth.dev_refresh_tokens add column if not exists session_id uuid;
create table if not exists auth.dev_recovery_codes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null
);
