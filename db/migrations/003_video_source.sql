-- Opportunities found in a video (YouTube, TikTok or Instagram) are saved with source 'video'.
alter table captures drop constraint if exists captures_source_check;
alter table captures add constraint captures_source_check check (source in ('extension', 'link', 'manual', 'video'));
