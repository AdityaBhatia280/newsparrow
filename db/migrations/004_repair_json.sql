-- Repairs JSON that was saved twice-encoded (a JSON string inside jsonb) by the production driver.
-- publik records: a string holding the record becomes the record again.
update publik_users
set record = (record #>> '{}')::jsonb
where jsonb_typeof(record) = 'string' and left(record #>> '{}', 1) = '{';

-- Profile settings: "settings || <string>" turned the object into an array of the object and strings.
-- Merge every object (or string holding an object) back into one object, later values winning.
update profiles p
set settings = coalesce((
  select jsonb_object_agg(x.key, x.value order by e.ord)
  from jsonb_array_elements(p.settings) with ordinality as e(v, ord)
  cross join lateral jsonb_each(
    case
      when jsonb_typeof(e.v) = 'object' then e.v
      when jsonb_typeof(e.v) = 'string' and left(e.v #>> '{}', 1) = '{' then (e.v #>> '{}')::jsonb
      else '{}'::jsonb
    end
  ) as x
), '{}'::jsonb)
where jsonb_typeof(p.settings) = 'array';

update profiles
set settings = case when left(settings #>> '{}', 1) = '{' then (settings #>> '{}')::jsonb else '{}'::jsonb end
where jsonb_typeof(settings) = 'string';
