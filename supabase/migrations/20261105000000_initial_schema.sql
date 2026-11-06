-- Trainer: initial schema
-- Every user-owned table carries user_id → auth.users(id) ON DELETE CASCADE,
-- so deleting the auth user removes all of their data.
-- RLS is enabled everywhere; clients can only touch rows where user_id = auth.uid().


-- ── helpers ────────────────────────────────────────────────────────────────
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ── profiles ───────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Full fitness profile as validated JSON plus a few queryable columns.
create table public.fitness_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  experience text not null check (experience in ('beginner','intermediate','advanced')),
  units text not null default 'metric' check (units in ('metric','imperial')),
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.training_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal text not null,               -- muscle | strength | endurance | weight_loss | general | hybrid | race
  is_primary boolean not null default false,
  race jsonb,                       -- { name, distanceKm, date, targetSeconds }
  target_date date,
  status text not null default 'active' check (status in ('active','achieved','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── planning ───────────────────────────────────────────────────────────────
create table public.training_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  block_start date not null,
  weeks int not null default 4 check (weeks between 1 and 26),
  source text not null default 'deterministic' check (source in ('deterministic','ai','manual')),
  status text not null default 'active' check (status in ('active','completed','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.scheduled_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid references public.training_plans(id) on delete set null,
  date date not null,
  kind text not null check (kind in ('strength','run','rest','mobility')),
  title text not null,
  status text not null default 'planned' check (status in ('planned','completed','skipped','partial')),
  source text not null default 'manual' check (source in ('deterministic','ai','manual')),
  strength jsonb,                   -- { focus, exercises: PlannedExercise[] }
  run jsonb,                        -- RunPrescription
  notes text,
  est_minutes int,
  completed_ref jsonb,              -- { type: 'workout'|'run', id }
  deleted_at timestamptz,           -- tombstone for offline sync
  updated_at timestamptz not null default now()
);
create index scheduled_sessions_user_date on public.scheduled_sessions (user_id, date);
create index scheduled_sessions_user_updated on public.scheduled_sessions (user_id, updated_at);

-- ── exercise library ──────────────────────────────────────────────────────
-- Built-in exercises have user_id NULL and are readable by everyone.
create table public.exercises (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  primary_muscle text not null,
  secondary_muscles text[] not null default '{}',
  equipment text[] not null default '{}',
  region text not null check (region in ('upper','lower','core')),
  pattern text not null,
  compound boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.workout_templates (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  focus text,
  exercises jsonb not null default '[]', -- PlannedExercise[]
  deleted_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ── strength logging ──────────────────────────────────────────────────────
create table public.workout_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  scheduled_session_id uuid,        -- soft link (no FK) so offline-created rows sync in any order
  template_id uuid,
  title text not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  notes text,
  rpe numeric(3,1),
  external_source text,
  external_id text,
  deleted_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, external_source, external_id)
);
create index workout_sessions_user_started on public.workout_sessions (user_id, started_at desc);
create index workout_sessions_user_updated on public.workout_sessions (user_id, updated_at);

create table public.workout_exercises (
  id uuid primary key,
  workout_id uuid not null references public.workout_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  exercise_id text not null,
  position int not null,
  rest_sec int not null default 90,
  planned_sets int,
  planned_reps_min int,
  planned_reps_max int,
  notes text
);
create index workout_exercises_workout on public.workout_exercises (workout_id);

create table public.exercise_sets (
  id uuid primary key,
  workout_exercise_id uuid not null references public.workout_exercises(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  position int not null,
  weight_kg numeric(6,2) not null default 0,
  reps int not null default 0,
  rpe numeric(3,1),
  completed boolean not null default false,
  warmup boolean not null default false
);
create index exercise_sets_exercise on public.exercise_sets (workout_exercise_id);

-- ── running ───────────────────────────────────────────────────────────────
create table public.running_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  scheduled_session_id uuid,        -- soft link (no FK) so offline-created rows sync in any order
  run_type text not null check (run_type in ('easy','recovery','long','tempo','intervals','hills','race')),
  started_at timestamptz not null,
  duration_sec int not null check (duration_sec >= 0),
  distance_km numeric(7,3) not null check (distance_km >= 0),
  elevation_gain_m numeric(7,1),
  source text not null check (source in ('gps','manual','treadmill','import')),
  splits jsonb,
  rpe numeric(3,1),
  notes text,
  calories_est int,
  external_source text,             -- 'apple_health' | 'health_connect' | 'strava' | 'garmin'
  external_id text,
  deleted_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, external_source, external_id) -- prevents duplicate imports
);
create index running_sessions_user_started on public.running_sessions (user_id, started_at desc);
create index running_sessions_user_updated on public.running_sessions (user_id, updated_at);

create table public.route_points (
  run_id uuid not null references public.running_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  seq int not null,
  lat double precision not null,
  lng double precision not null,
  alt real,
  accuracy real,
  recorded_at timestamptz not null,
  primary key (run_id, seq)
);

-- ── recovery & records ────────────────────────────────────────────────────
create table public.recovery_feedback (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  energy smallint not null check (energy between 1 and 5),
  soreness smallint not null check (soreness between 1 and 5),
  sleep smallint not null check (sleep between 1 and 5),
  stress smallint not null check (stress between 1 and 5),
  pain_area text,
  pain_severity smallint check (pain_severity between 0 and 10),
  notes text,
  updated_at timestamptz not null default now(),
  unique (user_id, date)
);

create table public.personal_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,                -- e.g. 'e1rm:bench_press', 'run_best:5'
  kind text not null check (kind in ('e1rm','max_weight','run_best')),
  exercise_id text,
  distance_km numeric(7,3),
  value numeric(10,2) not null,
  achieved_at timestamptz not null,
  source_id uuid,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- ── AI ────────────────────────────────────────────────────────────────────
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ai_messages (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  recommendation_id uuid,
  created_at timestamptz not null default now()
);
create index ai_messages_user_created on public.ai_messages (user_id, created_at);

create table public.ai_recommendations (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  source text not null check (source in ('ai','deterministic')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  proposal jsonb not null,
  warnings jsonb not null default '[]',
  excluded int[] not null default '{}',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Server-only: written by Edge Functions with the service role.
create table public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cached boolean not null default false,
  created_at timestamptz not null default now()
);
create index ai_usage_user_created on public.ai_usage (user_id, created_at desc);

create table public.ai_cache (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- ── integrations (future: Apple Health, Health Connect, Strava, Garmin) ───
create table public.integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('apple_health','health_connect','strava','garmin')),
  status text not null default 'connected' check (status in ('connected','disconnected','error')),
  scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  unique (user_id, provider)
);

-- ── updated_at triggers ───────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['profiles','fitness_profiles','training_goals','training_plans','scheduled_sessions',
    'workout_templates','workout_sessions','running_sessions','recovery_feedback','personal_records',
    'ai_conversations','ai_recommendations']
  loop
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

-- ── row level security ────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['fitness_profiles','training_goals','training_plans','scheduled_sessions',
    'workout_templates','workout_sessions','workout_exercises','exercise_sets','running_sessions','route_points',
    'recovery_feedback','personal_records','ai_conversations','ai_messages','ai_recommendations','integrations']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
create policy "own profile" on public.profiles for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter table public.exercises enable row level security;
create policy "read library and own" on public.exercises for select to authenticated
  using (user_id is null or user_id = (select auth.uid()));
create policy "write own exercises" on public.exercises for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "update own exercises" on public.exercises for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "delete own exercises" on public.exercises for delete to authenticated
  using (user_id = (select auth.uid()));

-- Users may read their own usage; only the service role writes it.
alter table public.ai_usage enable row level security;
create policy "read own usage" on public.ai_usage for select to authenticated using (user_id = (select auth.uid()));

alter table public.ai_cache enable row level security; -- no client policies: service role only

-- ── new-user bootstrap ────────────────────────────────────────────────────
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name) values (new.id, new.raw_user_meta_data->>'name');
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── account deletion ──────────────────────────────────────────────────────
-- Deletes the caller's auth user; ON DELETE CASCADE removes all their data.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
