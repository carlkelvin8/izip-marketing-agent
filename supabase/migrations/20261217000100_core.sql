-- Izip core: tenants, memory, agent runs, approvals, queue, cost ledger.
-- Everything lives in the private "app" schema, which is NOT exposed through the
-- Supabase Data API. AI money is stored in micros: 1 USD = 1,000,000 micros.

create schema if not exists app;
revoke all on schema app from public;

-- ---------------------------------------------------------------- roles
-- izip_app is the only login. It owns nothing, cannot bypass RLS, and has no
-- rights until it switches to one of the three roles below for one transaction.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'izip_user') then create role izip_user nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'izip_agent') then create role izip_agent nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'izip_system') then create role izip_system nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'izip_app') then create role izip_app nologin noinherit; end if;
end $$;
grant izip_user, izip_agent, izip_system to izip_app;
grant usage on schema app to izip_user, izip_agent, izip_system;

-- ---------------------------------------------------------------- types
create type app.org_role as enum ('viewer', 'editor', 'manager', 'admin', 'owner');
create type app.autonomy_mode as enum ('manual', 'semi', 'autonomous');
create type app.language as enum ('en', 'fil', 'taglish');
create type app.run_status as enum ('queued', 'running', 'succeeded', 'failed', 'cancelled');
create type app.approval_status as enum ('pending', 'approved', 'rejected', 'executed', 'failed', 'superseded');

-- ---------------------------------------------------------------- platform
create table app.platform_settings (
  id boolean primary key default true check (id),
  halted boolean not null default false
);
insert into app.platform_settings default values;

create table app.plans (
  code text primary key,
  name text not null,
  monthly_price_centavos bigint check (monthly_price_centavos >= 0), -- null = custom pricing
  ai_monthly_cap_micros bigint not null check (ai_monthly_cap_micros >= 0),
  is_public boolean not null default true
);
insert into app.plans values
  ('trial', 'Trial', 0, 1000000, false),
  ('starter', 'Starter', 99900, 4000000, true),
  ('professional', 'Professional', 249900, 11000000, true),
  ('business', 'Business', 599900, 27000000, true),
  ('enterprise', 'Enterprise', null, 100000000, true);

-- USD micros per one million tokens. Checked 2026-12-17 against provider pricing.
create table app.model_prices (
  model text primary key,
  provider text not null,
  input_micros bigint not null check (input_micros >= 0),
  cached_input_micros bigint not null check (cached_input_micros >= 0),
  cache_write_micros bigint not null check (cache_write_micros >= 0),
  output_micros bigint not null check (output_micros >= 0)
);
insert into app.model_prices values
  ('gpt-6-luna',        'openai',    100000,   10000,  125000,   500000),
  ('gpt-6.1-terra',     'openai',    1000000,  50000,  1250000,  5000000),
  ('gpt-6.2-sol',       'openai',    2000000,  100000, 2500000,  10000000),
  ('claude-haiku-5-5',  'anthropic', 100000,   10000,  125000,   500000),
  ('claude-sonnet-5-5', 'anthropic', 2000000,  100000, 2500000,  10000000),
  ('claude-opus-5-5',   'anthropic', 4000000,  200000, 5000000,  20000000),
  ('simulated',         'simulated', 0, 0, 0, 0);

-- ---------------------------------------------------------------- tenants
create table app.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  timezone text not null default 'Asia/Manila',
  plan_code text not null default 'trial' references app.plans (code),
  autonomy_mode app.autonomy_mode not null default 'manual',
  auto_actions text[] not null default '{}',
  automation_paused boolean not null default false,
  run_limit_micros bigint not null default 250000 check (run_limit_micros > 0),
  daily_limit_micros bigint not null default 500000 check (daily_limit_micros >= 0),
  monthly_limit_micros bigint not null default 5000000 check (monthly_limit_micros >= 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table app.memberships (
  org_id uuid not null references app.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role app.org_role not null,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on app.memberships (user_id);

create table app.brand_profiles (
  org_id uuid primary key references app.organizations (id) on delete cascade,
  industry text, description text, products text, website text, target_customers text,
  location text, objectives text, monthly_budget_php integer check (monthly_budget_php >= 0),
  personality text, colors text[] not null default '{}', typography text,
  language app.language not null default 'en',
  competitors text[] not null default '{}',
  prohibited_topics text[] not null default '{}',
  social_accounts text[] not null default '{}',
  content_preferences text,
  onboarding_completed_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- agent runs
create table app.agent_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references app.organizations (id) on delete cascade,
  kind text not null default 'agent' check (kind in ('agent', 'daily_summary')),
  trigger text not null check (trigger in ('user', 'schedule')),
  objective text not null check (length(objective) between 1 and 4000),
  status app.run_status not null default 'queued',
  state jsonb not null default '{}',
  checkpoint integer not null default 0,
  budget_micros bigint not null check (budget_micros > 0),
  reply text,
  error_code text,
  error_message text,
  cancel_requested boolean not null default false,
  idempotency_key text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  unique (org_id, id),
  unique (org_id, idempotency_key)
);
create index agent_runs_recent_idx on app.agent_runs (org_id, created_at desc);

create table app.agent_steps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  run_id uuid not null,
  seq integer not null,
  agent text not null,
  kind text not null check (kind in ('plan', 'tool', 'result', 'evaluation', 'notice')),
  tool text,
  title text not null,
  detail jsonb not null default '{}',
  ok boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (org_id, run_id) references app.agent_runs (org_id, id) on delete cascade,
  unique (org_id, run_id, seq)
);

create table app.llm_calls (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  run_id uuid not null,
  agent text not null,
  purpose text not null,
  model text not null references app.model_prices (model),
  status text not null default 'reserved' check (status in ('reserved', 'settled', 'failed')),
  cost_micros bigint not null check (cost_micros >= 0), -- worst case until settled
  input_tokens integer not null default 0,
  cached_input_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  output_tokens integer not null default 0,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  foreign key (org_id, run_id) references app.agent_runs (org_id, id) on delete cascade
);
create index llm_calls_org_time_idx on app.llm_calls (org_id, created_at);
create index llm_calls_run_idx on app.llm_calls (org_id, run_id);

-- ---------------------------------------------------------------- memory and knowledge
create table app.memories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references app.organizations (id) on delete cascade,
  kind text not null check (kind in ('fact', 'preference', 'instruction', 'learning')),
  content text not null check (length(btrim(content)) between 1 and 2000),
  source text not null check (source in ('user', 'agent')),
  run_id uuid,
  fts tsvector generated always as (to_tsvector('simple', content)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (org_id, run_id) references app.agent_runs (org_id, id) on delete set null (run_id),
  -- Only people give the agent standing instructions.
  check (source = 'user' or kind <> 'instruction')
);
create index memories_org_idx on app.memories (org_id, updated_at desc);
create index memories_fts_idx on app.memories using gin (fts);

create table app.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references app.organizations (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  content text not null check (length(content) between 1 and 200000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, id)
);
create table app.document_chunks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  document_id uuid not null,
  seq integer not null,
  content text not null,
  fts tsvector generated always as (to_tsvector('simple', content)) stored,
  foreign key (org_id, document_id) references app.documents (org_id, id) on delete cascade,
  unique (org_id, document_id, seq)
);
create index document_chunks_fts_idx on app.document_chunks using gin (fts);

-- ---------------------------------------------------------------- deliverables
create table app.strategies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references app.organizations (id) on delete cascade,
  run_id uuid,
  title text not null,
  summary text not null,
  body jsonb not null,
  status text not null default 'proposed' check (status in ('proposed', 'active', 'archived')),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  foreign key (org_id, run_id) references app.agent_runs (org_id, id) on delete set null (run_id)
);
create index strategies_org_idx on app.strategies (org_id, created_at desc);
create unique index strategies_one_active_idx on app.strategies (org_id) where status = 'active';

create table app.content_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references app.organizations (id) on delete cascade,
  run_id uuid,
  channel text not null check (channel in ('facebook', 'instagram', 'linkedin', 'x', 'tiktok', 'email', 'blog')),
  title text not null check (length(btrim(title)) between 1 and 200),
  body text not null check (length(btrim(body)) between 1 and 20000),
  hashtags text[] not null default '{}',
  visual_brief text,
  language app.language not null,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'posted', 'archived')),
  scheduled_for timestamptz,
  posted_at timestamptz,
  posted_url text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (org_id, run_id) references app.agent_runs (org_id, id) on delete set null (run_id),
  check (status <> 'scheduled' or scheduled_for is not null)
);
create index content_items_org_idx on app.content_items (org_id, created_at desc);
create index content_items_calendar_idx on app.content_items (org_id, scheduled_for) where scheduled_for is not null;

-- ---------------------------------------------------------------- approvals
create table app.approvals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references app.organizations (id) on delete cascade,
  run_id uuid,
  agent text not null,
  tool text not null,
  args jsonb not null,
  risk text not null check (risk in ('low', 'medium', 'high', 'critical')),
  title text not null,
  target_id uuid,          -- the record the action is about, when there is one
  target_version integer,  -- what the reviewer saw; the action is void if it changed
  status app.approval_status not null default 'pending',
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  result text,
  created_at timestamptz not null default now(),
  foreign key (org_id, run_id) references app.agent_runs (org_id, id) on delete set null (run_id)
);
create index approvals_org_idx on app.approvals (org_id, status, created_at desc);

-- ---------------------------------------------------------------- queue, schedules, audit
create table app.jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references app.organizations (id) on delete cascade,
  kind text not null check (kind in ('run', 'approval')),
  ref_id uuid not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'dead')),
  run_at timestamptz not null default now(),
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  locked_by text,
  lease_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (kind, ref_id)
);
create index jobs_org_idx on app.jobs (org_id, status);
create index jobs_queued_idx on app.jobs (run_at) where status = 'queued';

create table app.schedules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references app.organizations (id) on delete cascade,
  kind text not null check (kind in ('daily_summary', 'weekly_plan', 'monthly_review')),
  enabled boolean not null default false,
  hour integer not null default 8 check (hour between 0 and 23),
  next_run_at timestamptz,
  last_run_at timestamptz,
  unique (org_id, kind)
);
create index schedules_due_idx on app.schedules (next_run_at) where enabled;

create table app.worker_heartbeats (worker_id text primary key, seen_at timestamptz not null default now());

create table app.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references app.organizations (id) on delete cascade,
  actor_type text not null check (actor_type in ('user', 'agent', 'system')),
  actor_id text,
  action text not null,
  target_id uuid,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_log_org_idx on app.audit_log (org_id, id desc);

-- ---------------------------------------------------------------- context helpers
create function app.current_user_id() returns uuid language sql stable set search_path = '' as
$$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create function app.current_org_id() returns uuid language sql stable set search_path = '' as
$$ select nullif(current_setting('app.org_id', true), '')::uuid $$;

-- SECURITY DEFINER so policies on memberships do not recurse. Only ever answers
-- for the user of the current transaction.
create function app.my_orgs(min_role app.org_role) returns setof uuid
language sql stable security definer set search_path = '' as
$$ select org_id from app.memberships where user_id = app.current_user_id() and role >= min_role $$;

-- ---------------------------------------------------------------- triggers
create function app.touch() returns trigger language plpgsql set search_path = '' as
$$ begin new.updated_at := now(); return new; end $$;
create trigger touch before update on app.organizations for each row execute function app.touch();
create trigger touch before update on app.brand_profiles for each row execute function app.touch();
create trigger touch before update on app.memories for each row execute function app.touch();

create function app.content_versioning() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.version := old.version;
  if (new.channel, new.title, new.body, new.hashtags, new.visual_brief)
     is distinct from (old.channel, old.title, old.body, old.hashtags, old.visual_brief) then
    new.version := old.version + 1;
  end if;
  return new;
end $$;
create trigger content_versioning before update on app.content_items
  for each row execute function app.content_versioning();

-- Editing a draft voids any approval request that showed the old text.
create function app.supersede_stale_approvals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update app.approvals set status = 'superseded', result = 'The content was edited after this was requested.'
  where org_id = new.org_id and target_id = new.id and status = 'pending';
  return null;
end $$;
create trigger supersede_stale_approvals after update on app.content_items
  for each row when (new.version <> old.version) execute function app.supersede_stale_approvals();

-- ---------------------------------------------------------------- operations
create function app.create_organization(p_name text, p_timezone text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := app.current_user_id(); v_org uuid;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;
  perform now() at time zone p_timezone; -- fails on an unknown zone
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 1));
  if (select count(*) from app.organizations where created_by = v_user) >= 3 then
    raise exception 'organization_limit';
  end if;
  insert into app.organizations (name, timezone, created_by) values (btrim(p_name), p_timezone, v_user)
    returning id into v_org;
  insert into app.memberships (org_id, user_id, role) values (v_org, v_user, 'owner');
  insert into app.brand_profiles (org_id) values (v_org);
  insert into app.schedules (org_id, kind) values (v_org, 'daily_summary'), (v_org, 'weekly_plan'), (v_org, 'monthly_review');
  insert into app.audit_log (org_id, actor_type, actor_id, action)
    values (v_org, 'user', v_user::text, 'organization.created');
  return v_org;
end $$;

-- Emergency stop. Managers may use it even though they cannot change other settings.
create function app.set_automation_paused(p_org uuid, p_paused boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_org not in (select app.my_orgs('manager')) then return false; end if;
  update app.organizations set automation_paused = p_paused where id = p_org;
  return true;
end $$;

create function app.enqueue_job(p_org uuid, p_kind text, p_ref uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_org not in (select app.my_orgs('editor')) then raise exception 'not_allowed'; end if;
  insert into app.jobs (org_id, kind, ref_id) values (p_org, p_kind, p_ref) on conflict (kind, ref_id) do nothing;
end $$;

create function app.claim_job(p_worker text, p_lease interval) returns setof app.jobs
language plpgsql security definer set search_path = '' as $$
begin
  if (select halted from app.platform_settings) then return; end if;

  -- A job whose worker vanished too many times is given up on, visibly.
  with lost as (
    update app.jobs set status = 'dead', last_error = 'worker_lost'
    where status = 'running' and lease_until < now() and attempts >= max_attempts
    returning kind, ref_id
  )
  update app.agent_runs r set status = 'failed', finished_at = now(), error_code = 'worker_lost',
    error_message = 'The worker stopped several times while running this, so it was given up on.'
  from lost where lost.kind = 'run' and r.id = lost.ref_id and r.status in ('queued', 'running');

  return query
  update app.jobs set status = 'running', attempts = attempts + 1, locked_by = p_worker, lease_until = now() + p_lease
  where id = (
    select j.id from app.jobs j join app.organizations o on o.id = j.org_id
    where ((j.status = 'queued' and j.run_at <= now())
           or (j.status = 'running' and j.lease_until < now() and j.attempts < j.max_attempts))
      and (not o.automation_paused or j.kind = 'approval')
      -- one busy tenant must not take every worker
      and (select count(*) from app.jobs b
           where b.org_id = j.org_id and b.status = 'running' and b.lease_until >= now()) < 2
    order by j.run_at limit 1 for update of j skip locked
  )
  returning *;
end $$;

create function app.extend_lease(p_job uuid, p_worker text, p_lease interval) returns boolean
language sql security definer set search_path = '' as $$
  with u as (update app.jobs set lease_until = now() + p_lease
             where id = p_job and locked_by = p_worker and status = 'running' returning 1)
  select exists (select 1 from u)
$$;

-- p_outcome: done, retry (counts as an attempt), release (does not; used for pause)
create function app.settle_job(p_job uuid, p_worker text, p_outcome text, p_delay interval, p_error text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  update app.jobs set
    status = case when p_outcome = 'done' then 'done'
                  when p_outcome = 'retry' and attempts >= max_attempts then 'dead' else 'queued' end,
    attempts = case when p_outcome = 'release' then greatest(attempts - 1, 0) else attempts end,
    run_at = now() + p_delay, last_error = p_error, locked_by = null, lease_until = null
  where id = p_job and locked_by = p_worker and status = 'running'
  returning status into v_status;
  return v_status;
end $$;

create function app.next_occurrence(p_kind text, p_hour integer, p_tz text, p_after timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare v_local timestamp := p_after at time zone p_tz; v_next timestamp;
begin
  v_next := case p_kind
    when 'daily_summary' then date_trunc('day', v_local)
    when 'weekly_plan' then date_trunc('week', v_local)
    else date_trunc('month', v_local) end + make_interval(hours => p_hour);
  if v_next <= v_local then
    v_next := v_next + case p_kind when 'daily_summary' then interval '1 day'
                                   when 'weekly_plan' then interval '7 days'
                                   else interval '1 month' end;
  end if;
  return v_next at time zone p_tz;
end $$;

create function app.set_next_run() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.enabled and (not old.enabled or new.hour <> old.hour) then
    new.next_run_at := app.next_occurrence(new.kind, new.hour,
      (select timezone from app.organizations where id = new.org_id), now());
  elsif not new.enabled then
    new.next_run_at := null;
  end if;
  return new;
end $$;
create trigger set_next_run before update on app.schedules for each row execute function app.set_next_run();

-- Turns due schedules into runs. After downtime a schedule fires once, not once per missed slot.
create function app.tick_schedules() returns integer
language plpgsql security definer set search_path = '' as $$
declare s record; v_run uuid; n integer := 0;
begin
  for s in
    select sc.*, o.timezone, o.run_limit_micros, o.automation_paused
    from app.schedules sc join app.organizations o on o.id = sc.org_id
    where sc.enabled and sc.next_run_at <= now()
    order by sc.next_run_at limit 100 for update of sc skip locked
  loop
    update app.schedules set
      last_run_at = case when s.automation_paused then last_run_at else now() end,
      next_run_at = app.next_occurrence(s.kind, s.hour, s.timezone, now())
    where id = s.id;
    continue when s.automation_paused;
    insert into app.agent_runs (org_id, kind, trigger, objective, budget_micros, idempotency_key)
    values (s.org_id, case when s.kind = 'daily_summary' then 'daily_summary' else 'agent' end, 'schedule',
      case s.kind
        when 'daily_summary' then 'Daily activity summary'
        when 'weekly_plan' then 'Prepare the content calendar for the next 7 days. Use the active strategy, avoid repeating recent content, draft each item and propose a time for it.'
        else 'Review the marketing strategy for the coming month against the business objectives and the work done so far. Propose an updated strategy if a change is justified.' end,
      s.run_limit_micros, 'schedule:' || s.id || ':' || extract(epoch from s.next_run_at)::bigint)
    on conflict (org_id, idempotency_key) do nothing returning id into v_run;
    if v_run is not null then
      insert into app.jobs (org_id, kind, ref_id) values (s.org_id, 'run', v_run);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

create function app.beat(p_worker text) returns void language sql security definer set search_path = '' as $$
  delete from app.worker_heartbeats where seen_at < now() - interval '1 day';
  insert into app.worker_heartbeats (worker_id) values (p_worker)
  on conflict (worker_id) do update set seen_at = now();
$$;
create function app.worker_last_seen() returns timestamptz
language sql stable security definer set search_path = '' as
$$ select max(seen_at) from app.worker_heartbeats $$;

revoke execute on all functions in schema app from public;
grant execute on function app.current_user_id(), app.current_org_id(), app.my_orgs(app.org_role) to izip_user, izip_agent;
grant execute on function app.enqueue_job(uuid, text, uuid), app.create_organization(text, text),
  app.set_automation_paused(uuid, boolean), app.worker_last_seen() to izip_user;
grant execute on function app.claim_job(text, interval), app.extend_lease(uuid, text, interval),
  app.settle_job(uuid, text, text, interval, text), app.tick_schedules(), app.beat(text) to izip_system;

-- ---------------------------------------------------------------- row level security
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t);
  end loop;

  -- people read what belongs to their organizations
  foreach t in array array['memberships', 'brand_profiles', 'agent_runs', 'agent_steps', 'llm_calls', 'memories',
      'documents', 'document_chunks', 'strategies', 'content_items', 'approvals', 'schedules', 'audit_log'] loop
    execute format('create policy member_read on app.%I for select to izip_user
      using (org_id in (select app.my_orgs(''viewer'')))', t);
    execute format('grant select on app.%I to izip_user', t);
  end loop;

  -- the worker reads and works inside exactly one organization
  foreach t in array array['brand_profiles', 'agent_runs', 'agent_steps', 'llm_calls', 'memories', 'documents',
      'document_chunks', 'strategies', 'content_items', 'approvals', 'schedules'] loop
    execute format('create policy agent_read on app.%I for select to izip_agent
      using (org_id = (select app.current_org_id()))', t);
    execute format('grant select on app.%I to izip_agent', t);
  end loop;
  foreach t in array array['agent_steps', 'llm_calls', 'memories', 'strategies', 'content_items', 'approvals', 'audit_log'] loop
    execute format('create policy agent_insert on app.%I for insert to izip_agent
      with check (org_id = (select app.current_org_id()))', t);
    execute format('grant insert on app.%I to izip_agent', t);
  end loop;
  foreach t in array array['agent_runs', 'llm_calls', 'strategies', 'content_items'] loop
    execute format('create policy agent_update on app.%I for update to izip_agent
      using (org_id = (select app.current_org_id())) with check (org_id = (select app.current_org_id()))', t);
    execute format('grant update on app.%I to izip_agent', t);
  end loop;

  -- editors and up work on content and knowledge
  foreach t in array array['memories', 'documents', 'document_chunks', 'content_items', 'agent_runs', 'audit_log'] loop
    execute format('create policy editor_insert on app.%I for insert to izip_user
      with check (org_id in (select app.my_orgs(''editor'')))', t);
    execute format('grant insert on app.%I to izip_user', t);
  end loop;
  foreach t in array array['memories', 'content_items', 'agent_runs'] loop
    execute format('create policy editor_update on app.%I for update to izip_user
      using (org_id in (select app.my_orgs(''editor''))) with check (org_id in (select app.my_orgs(''editor'')))', t);
  end loop;
  foreach t in array array['memories', 'documents'] loop
    execute format('create policy editor_delete on app.%I for delete to izip_user
      using (org_id in (select app.my_orgs(''editor'')))', t);
    execute format('grant delete on app.%I to izip_user', t);
  end loop;
end $$;
grant update (kind, content, source) on app.memories to izip_user;
grant update (channel, title, body, hashtags, visual_brief, language, status, scheduled_for, posted_at, posted_url)
  on app.content_items to izip_user;
grant update (cancel_requested, status, finished_at) on app.agent_runs to izip_user;

create policy member_read on app.organizations for select to izip_user using (id in (select app.my_orgs('viewer')));
create policy admin_update on app.organizations for update to izip_user
  using (id in (select app.my_orgs('admin'))) with check (id in (select app.my_orgs('admin')));
create policy owner_delete on app.organizations for delete to izip_user using (id in (select app.my_orgs('owner')));
create policy agent_read on app.organizations for select to izip_agent using (id = (select app.current_org_id()));
grant select, delete on app.organizations to izip_user;
grant select on app.organizations to izip_agent;
grant update (name, timezone, autonomy_mode, auto_actions, run_limit_micros, daily_limit_micros, monthly_limit_micros)
  on app.organizations to izip_user;

create policy manager_update on app.brand_profiles for update to izip_user
  using (org_id in (select app.my_orgs('manager'))) with check (org_id in (select app.my_orgs('manager')));
grant update on app.brand_profiles to izip_user;

create policy manager_update on app.schedules for update to izip_user
  using (org_id in (select app.my_orgs('manager'))) with check (org_id in (select app.my_orgs('manager')));
grant update (enabled, hour) on app.schedules to izip_user;

-- A person decides a pending request, in their own name. The worker can only record
-- what happened to a request that a person approved.
create policy manager_decide on app.approvals for update to izip_user
  using (status = 'pending' and org_id in (select app.my_orgs('manager')))
  with check (status in ('approved', 'rejected') and decided_by = (select app.current_user_id())
              and org_id in (select app.my_orgs('manager')));
grant update (status, decided_by, decided_at, decision_note) on app.approvals to izip_user;
create policy agent_record_result on app.approvals for update to izip_agent
  using (status = 'approved' and org_id = (select app.current_org_id()))
  with check (status in ('executed', 'failed', 'superseded') and org_id = (select app.current_org_id()));
grant update (status, result) on app.approvals to izip_agent;

create policy read_plans on app.plans for select to izip_user, izip_agent using (true);
create policy read_prices on app.model_prices for select to izip_agent using (true);
create policy read_settings on app.platform_settings for select to izip_agent using (true);
grant select on app.plans to izip_user, izip_agent;
grant select on app.model_prices, app.platform_settings to izip_agent;
