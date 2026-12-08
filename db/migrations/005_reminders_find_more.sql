-- Reminders and the calendar link, Find more, results and the activities list, recommenders, share links and
-- page checks. The college search had no screen; its tables go.

-- The calendar subscription link carries this random id plus a signature, so a copy of the database alone can't
-- read anyone's calendar. A new id ends the old link; null means no link.
alter table profiles add column if not exists calendar_feed_id uuid;
create unique index if not exists profiles_calendar_feed on profiles (calendar_feed_id) where calendar_feed_id is not null;

-- Every email Sparrow sends: at most one per person per day (ref = 'daily:2026-12-09') or week (ref = 'weekly:2026-W50').
create table email_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users (id) on delete cascade,
  kind text not null check (kind in ('daily', 'weekly', 'test')),
  ref text not null,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  subject text,
  provider_id text,
  error text,
  created_at timestamptz not null default now(),
  unique (user_id, ref)
);
create index email_log_created on email_log (created_at desc);

-- What a reminder already covered (for example 'due:<capture id>:3d:2027-01-15'), so it isn't repeated next time.
create table reminder_marks (
  user_id uuid not null references app_users (id) on delete cascade,
  ref text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, ref)
);

-- Results the student reports, where a Find more entry came from, and when they last looked at a page change.
alter table captures add column if not exists result text check (result in ('accepted', 'waitlisted', 'not_accepted', 'withdrew'));
alter table captures add column if not exists result_at timestamptz;
alter table captures add column if not exists catalog_id text;
alter table captures add column if not exists page_seen_at timestamptz;
create index if not exists captures_catalog on captures (catalog_id) where catalog_id is not null;
create index if not exists captures_url on captures (url);
alter table captures drop constraint if exists captures_source_check;
alter table captures add constraint captures_source_check check (source in ('extension', 'link', 'manual', 'video', 'catalog', 'shared'));

-- Saved opportunity pages, checked about once a week for changed dates. Public page addresses only; no one's data.
create table page_checks (
  url text primary key,
  dates text[] not null default '{}',
  added text[] not null default '{}',
  removed text[] not null default '{}',
  checked_at timestamptz,
  changed_at timestamptz,
  failures smallint not null default 0
);
create index page_checks_due on page_checks (checked_at nulls first);

-- Who's writing a letter of recommendation for an opportunity. Sparrow never contacts them; the student does.
create table recommenders (
  id uuid primary key default gen_random_uuid(),
  capture_id uuid not null references captures (id) on delete cascade,
  user_id uuid not null references app_users (id) on delete cascade,
  name text not null,
  role text not null default 'teacher',
  email text,
  status text not null default 'to_ask' check (status in ('to_ask', 'asked', 'confirmed', 'submitted')),
  asked_on date,
  due date,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index recommenders_capture on recommenders (capture_id, created_at);
create index recommenders_user on recommenders (user_id);

-- The activities list (Common App style): up to 10 activities and 5 honors, often started from an accepted program.
create table activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users (id) on delete cascade,
  kind text not null check (kind in ('activity', 'honor')),
  capture_id uuid references captures (id) on delete set null,
  category text,
  title text not null default '',
  organization text not null default '',
  description text not null default '',
  grades smallint[] not null default '{}',
  timing text check (timing in ('school', 'break', 'all_year')),
  hours_per_week smallint check (hours_per_week between 0 and 168),
  weeks_per_year smallint check (weeks_per_year between 0 and 52),
  levels text[] not null default '{}',
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index activities_user on activities (user_id, kind, sort);

-- "Send to a friend": a link to one opportunity's public facts. Never the sender's notes, answers or status.
create table share_links (
  token text primary key,
  capture_id uuid not null unique references captures (id) on delete cascade,
  user_id uuid not null references app_users (id) on delete cascade,
  opens integer not null default 0,
  saves integer not null default 0,
  created_at timestamptz not null default now()
);
create index share_links_user on share_links (user_id);

-- Programs students suggest for Find more, reviewed by Sparrow's admins.
create table catalog_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users (id) on delete cascade,
  url text not null,
  name text,
  note text,
  status text not null default 'new' check (status in ('new', 'added', 'declined')),
  created_at timestamptz not null default now()
);
create index catalog_suggestions_status on catalog_suggestions (status, created_at desc);

drop table if exists college_shortlist;
drop table if exists colleges;

alter table email_log enable row level security;
alter table reminder_marks enable row level security;
alter table page_checks enable row level security;
alter table recommenders enable row level security;
alter table activities enable row level security;
alter table share_links enable row level security;
alter table catalog_suggestions enable row level security;
