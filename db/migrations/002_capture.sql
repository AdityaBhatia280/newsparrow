-- Sparrow, refocused: capture an opportunity from any page, plan it, and answer its questions from your own answer bank.
-- The catalog, advisor, contributions, rewards and the old tracker are retired.
drop table if exists advisor_messages cascade;
drop table if exists advisor_threads cascade;
drop table if exists reward_transactions cascade;
drop table if exists submissions cascade;
drop table if exists audit_events cascade;
drop table if exists tasks cascade;
drop table if exists saved_items cascade;
drop table if exists opportunity_evidence cascade;
drop table if exists opportunities cascade;
drop table if exists activities cascade;

-- Reusable answers in the student's own words ("Tell us about yourself", "Why this program", ...).
create table answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users (id) on delete cascade,
  category text not null default 'other',
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index answers_user on answers (user_id, updated_at desc);

-- One saved opportunity. Capturing the same page again refreshes it.
create table captures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users (id) on delete cascade,
  url text not null,
  site text,
  title text not null,
  organization text,
  kind text,
  summary text,
  eligibility text,
  cost text,
  location text,
  deadline date,
  deadline_quote text,
  requirements text[] not null default '{}',
  status text not null default 'saved' check (status in ('saved', 'working', 'submitted', 'accepted', 'closed')),
  note text not null default '',
  ai_status text not null default 'none' check (ai_status in ('none', 'done', 'failed')),
  source text not null default 'extension' check (source in ('extension', 'link', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, url)
);
create index captures_user on captures (user_id, created_at desc);

create table capture_steps (
  id uuid primary key default gen_random_uuid(),
  capture_id uuid not null references captures (id) on delete cascade,
  user_id uuid not null references app_users (id) on delete cascade,
  title text not null,
  due date,
  done_at timestamptz,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index capture_steps_capture on capture_steps (capture_id, position);

create table capture_questions (
  id uuid primary key default gen_random_uuid(),
  capture_id uuid not null references captures (id) on delete cascade,
  user_id uuid not null references app_users (id) on delete cascade,
  position integer not null default 0,
  prompt text not null,
  limit_text text,
  draft text not null default '',
  answer_id uuid references answers (id) on delete set null,
  status text not null default 'todo' check (status in ('todo', 'draft', 'ready')),
  updated_at timestamptz not null default now()
);
create index capture_questions_capture on capture_questions (capture_id, position);

-- The Chrome extension signs in with a long random token; only its SHA-256 is stored.
create table extension_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users (id) on delete cascade,
  token_hash text not null unique,
  label text not null default 'Chrome',
  session_version integer not null, -- "Sign out everywhere" bumps the account's version and ends older tokens
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index extension_tokens_user on extension_tokens (user_id);

alter table answers enable row level security;
alter table captures enable row level security;
alter table capture_steps enable row level security;
alter table capture_questions enable row level security;
alter table extension_tokens enable row level security;
