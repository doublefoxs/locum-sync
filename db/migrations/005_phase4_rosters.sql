insert into rosters (hospital_id, name, slug, invite_slug, profession_codes)
select h.id, r.name, r.slug, substr(md5(random()::text || r.slug), 1, 10), r.codes
from hospitals h,
  (values
    ('Obstetrics & Gynaecology', 'obgyn', array['obgyn']::text[]),
    ('Surgery', 'surgery', array['surgeon']::text[])
  ) as r(name, slug, codes)
where h.slug = 'onehealth'
on conflict (hospital_id, slug) do nothing;
