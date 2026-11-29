do $$
begin
  if not exists (select 1 from pg_type where typname = 'nysc_status') then
    create type nysc_status as enum ('not_started', 'in_progress', 'completed');
  end if;
end $$;

alter table staff
  add column if not exists nysc_status nysc_status not null default 'not_started';

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_name = 'staff' and column_name = 'did_nysc'
  ) then
    update staff set nysc_status = 'completed' where did_nysc is true;
    alter table staff drop column did_nysc;
  end if;
end $$;
