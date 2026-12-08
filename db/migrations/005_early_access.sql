-- Testers who opened Sparrow's early-access link may use the app before launch.
alter table app_users add column if not exists early_access boolean not null default false;
