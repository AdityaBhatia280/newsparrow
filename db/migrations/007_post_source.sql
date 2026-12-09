-- Opportunities found in posts the student pasted (their LinkedIn likes, for example): source 'post', with the post's name and link.
alter table captures drop constraint if exists captures_source_check;
alter table captures add constraint captures_source_check check (source in ('extension', 'link', 'manual', 'video', 'catalog', 'shared', 'post'));
-- The name and link a post gave, so pasting the same posts again shows what's already saved.
alter table captures add column if not exists post_name text, add column if not exists post_url text;
