-- Published acceptance rates. A rate is stored only with the sentence it came from and the page it was on.
-- Sparrow never estimates a student's personal chances.

-- Rates read from a program's own site, shared by every student who saves that program (so a lookup is paid once).
-- program_key is the program's site address without www, query or trailing slash. A rate found on another site
-- (a blog or a news story) is never shared: it stays on the one student's saved program.
create table acceptance_rates (
  program_key text primary key,
  status text not null check (status in ('found', 'not_published')),
  percent numeric(5, 2) check (percent > 0 and percent < 100),
  rate_text text,
  detail text,
  year int,
  quote text,
  source_url text,
  checked_at timestamptz not null default now(),
  check (status = 'not_published' or (percent is not null and quote is not null and source_url is not null))
);

-- This student's rate for a saved program: { status, percent, text, detail, year, quote, sourceUrl, checkedAt, shared }.
alter table captures add column if not exists rate jsonb;
-- When a lookup started, so two tabs (or the extension and the site) don't pay for the same one twice.
alter table captures add column if not exists rate_looking_at timestamptz;
