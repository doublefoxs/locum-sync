-- =============================================================================
-- Locum Sync — Neon Postgres schema
-- Run against Neon using the DIRECT (non-pooled) connection string.
-- Idempotent enough for a fresh database; for changes later, use proper migrations.
--
-- Design notes
--  * All access goes through server-side functions. The browser never gets the DB URL.
--  * Roles/permissions live in these tables (roster_access, hospital_roles), NOT in the
--    auth provider. The auth provider only proves "who is this" via staff.auth_user_id.
--  * Money is stored as whole naira (integer). Times are timestamptz (UTC); show as Africa/Lagos.
--  * "Seat-holding" assignment statuses: booked, pending_reconfirmation, checked_in,
--    completed, no_show.  A no_show keeps its seat until an admin releases it.
-- =============================================================================

create extension if not exists btree_gist;   -- needed for the no-overlap constraint
-- If CREATE EXTENSION is not permitted on your plan, remove the exclusion constraint
-- "assignments_no_overlap" below and enforce overlap in application code inside a transaction.

-- ---------- enums ----------
create type access_status    as enum ('pending','active','suspended','removed','declined');
create type roster_role      as enum ('member','roster_admin');
create type hospital_role    as enum ('super_admin','finance');
create type slot_visibility  as enum ('broadcast','targeted');
create type assignment_status as enum
  ('booked','pending_reconfirmation','checked_in','completed','no_show','cancelled','released');
create type scan_method      as enum ('qr','manual');
create type payment_status   as enum ('pending','confirmed','paid','disputed');
create type nysc_status      as enum ('not_started','in_progress','completed');

-- ---------- reference: professions ----------
create table professions (
  code        text primary key,          -- e.g. 'medical_officer'
  label       text not null,
  regulator   text not null              -- MDCN, NMCN, PCN, MLSCN, RRBN, ...
);

-- ---------- tenancy ----------
create table hospitals (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  slug           text not null unique,
  invite_slug    text not null unique,                 -- /join/<invite_slug>
  invite_active  boolean not null default true,
  timezone       text not null default 'Africa/Lagos',
  grace_minutes  integer not null default 15,          -- lateness grace window
  early_signin_minutes integer not null default 60,    -- how early a scan is accepted
  created_at     timestamptz not null default now()
);

create table rosters (
  id               uuid primary key default gen_random_uuid(),
  hospital_id      uuid not null references hospitals(id) on delete cascade,
  name             text not null,                      -- "Medical Officers", "Nursing", "Pediatrics"
  slug             text not null,
  invite_slug      text not null unique,               -- roster-specific link
  invite_active    boolean not null default true,
  profession_codes text[] not null default '{}',       -- professions auto-routed to this roster
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  unique (hospital_id, slug)
);

-- ---------- people ----------
create table staff (
  id                    uuid primary key default gen_random_uuid(),
  auth_user_id          text unique,                   -- id from the auth provider (null for an off-roster doctor)
  is_placeholder        boolean not null default false, -- recorded by an admin, no account yet
  invite_token          text,                          -- secret in /join/doctor/<token>
  invite_roster_id      uuid references rosters(id),
  invite_sent_at        timestamptz,
  invite_accepted_at    timestamptz,
  invite_expires_at     timestamptz,
  merged_into_staff_id  uuid references staff(id),      -- set when a placeholder is linked to a real login
  full_name             text not null,
  email                 text,
  phone                 text,
  profession_code       text references professions(code),
  profession_other      text,                          -- when profession is "other"
  school                text,
  graduation_year       integer,
  training_finished_year integer,                      -- housejob (doctors) / internship (others)
  training_place        text,
  nysc_status           nysc_status not null default 'not_started',
  nysc_year             integer,
  nysc_place            text,
  currently_working     boolean,
  current_workplace     text,
  has_full_registration boolean,
  license_number        text,
  license_valid_through integer,                       -- year
  bank_name             text,
  account_number        text,                          -- sensitive: visible to owner + finance only
  account_name          text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create unique index staff_invite_token_key
  on staff (invite_token)
  where invite_token is not null;
create index staff_placeholder_idx
  on staff (is_placeholder)
  where is_placeholder;

-- hospital-wide roles (super admin, finance)
create table hospital_roles (
  hospital_id uuid not null references hospitals(id) on delete cascade,
  staff_id    uuid not null references staff(id) on delete cascade,
  role        hospital_role not null,
  primary key (hospital_id, staff_id, role)
);

-- membership of a roster (the "pool" + gatekeeping)
create table roster_access (
  id             uuid primary key default gen_random_uuid(),
  roster_id      uuid not null references rosters(id) on delete cascade,
  staff_id       uuid not null references staff(id) on delete cascade,
  role_on_roster roster_role not null default 'member',
  status         access_status not null default 'pending',
  requested_at   timestamptz not null default now(),
  responded_at   timestamptz,
  updated_by     uuid references staff(id),
  unique (roster_id, staff_id)
);
create index on roster_access (staff_id);
create index on roster_access (roster_id, status);

-- phones/devices seen per person (anti-proxy logging)
create table staff_devices (
  id           uuid primary key default gen_random_uuid(),
  staff_id     uuid not null references staff(id) on delete cascade,
  device_hash  text not null,                          -- hashed device identifier
  user_agent   text,
  first_seen   timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  unique (staff_id, device_hash)
);
create index on staff_devices (device_hash);

-- ---------- the board ----------
-- a unit = a column on a roster board
create table units (
  id                       uuid primary key default gen_random_uuid(),
  roster_id                uuid not null references rosters(id) on delete cascade,
  name                     text not null,              -- "IPD", "OPD 2", "Ward A"
  duration_label           text not null,              -- "24h", "9am–5pm", "12h" (shown in header)
  default_start            time not null,              -- local (hospital tz) start time
  default_duration_minutes integer not null check (default_duration_minutes > 0),
  default_pay_ngn          integer not null default 0 check (default_pay_ngn >= 0),
  position                 integer not null default 0, -- column order
  archived_at              timestamptz,                -- soft delete (keeps history for finance)
  created_at               timestamptz not null default now(),
  unique (roster_id, name)
);

-- a slot = a cell that needs cover (a unit on a date). Non-slot cells are simply "blocked".
create table slots (
  id          uuid primary key default gen_random_uuid(),
  roster_id   uuid not null references rosters(id) on delete cascade,
  unit_id     uuid not null references units(id),
  slot_date   date not null,                           -- local date the shift starts on
  start_at    timestamptz not null,
  end_at      timestamptz not null,
  pay_ngn     integer not null check (pay_ngn >= 0),   -- fixed pay for this slot
  capacity    smallint not null default 1 check (capacity >= 1),   -- number of seats
  visibility  slot_visibility not null default 'broadcast',
  is_draft    boolean not null default false,            -- true: admin-only until published
  cancelled_at timestamptz,
  version     integer not null default 1,              -- bump on time/pay change (drives reconfirmation)
  created_by  uuid references staff(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (end_at > start_at),
  unique (unit_id, slot_date, start_at)
);
create index on slots (roster_id, slot_date);

-- when visibility = 'targeted': who may see it (usually exactly one person)
create table slot_targets (
  slot_id  uuid not null references slots(id) on delete cascade,
  staff_id uuid not null references staff(id) on delete cascade,
  primary key (slot_id, staff_id)
);

-- a staff member taking one seat of a slot
create table assignments (
  id                      uuid primary key default gen_random_uuid(),
  slot_id                 uuid not null references slots(id) on delete cascade,
  staff_id                uuid not null references staff(id),
  status                  assignment_status not null default 'booked',
  claimed_at              timestamptz not null default now(),
  slot_version_confirmed  integer,                     -- slot.version the staff last agreed to
  reconfirm_requested_at  timestamptz,
  reconfirmed_at          timestamptz,
  released_at             timestamptz,
  released_by             uuid references staff(id),
  during                  tstzrange,                   -- copy of slot start/end; kept by triggers
  created_at              timestamptz not null default now()
);
create index on assignments (staff_id);
create index on assignments (slot_id);
create unique index assignments_one_active_per_staff_slot
  on assignments (slot_id, staff_id)
  where status in ('booked','pending_reconfirmation','checked_in','completed','no_show');

-- fill `during` from the slot on insert
create function set_assignment_during() returns trigger as $$
begin
  select tstzrange(s.start_at, s.end_at, '[)') into new.during from slots s where s.id = new.slot_id;
  return new;
end $$ language plpgsql;
create trigger assignments_set_during before insert on assignments
  for each row execute function set_assignment_during();

-- keep `during` in sync when an admin changes a slot's time
create function sync_assignment_times() returns trigger as $$
begin
  update assignments set during = tstzrange(new.start_at, new.end_at, '[)') where slot_id = new.id;
  return new;
end $$ language plpgsql;
create trigger slots_sync_times after update of start_at, end_at on slots
  for each row execute function sync_assignment_times();

-- a person cannot hold two overlapping live shifts (across ALL rosters)
alter table assignments add constraint assignments_no_overlap
  exclude using gist (staff_id with =, during with &&)
  where (status in ('booked','pending_reconfirmation','checked_in'));

-- never exceed a slot's seat count, even with two people clicking at once
create function enforce_slot_capacity() returns trigger as $$
declare cap integer; taken integer;
begin
  if new.status in ('booked','pending_reconfirmation','checked_in','completed','no_show') then
    select capacity into cap from slots where id = new.slot_id for update;   -- serialises concurrent claims
    select count(*) into taken from assignments
      where slot_id = new.slot_id
        and status in ('booked','pending_reconfirmation','checked_in','completed','no_show');
    if taken >= cap then
      raise exception 'slot % is full', new.slot_id using errcode = '23514';
    end if;
  end if;
  return new;
end $$ language plpgsql;
create trigger assignments_capacity before insert on assignments
  for each row execute function enforce_slot_capacity();

-- convenience: seats taken per slot
create view slot_fill as
select s.id as slot_id, s.capacity,
       count(a.id) filter (where a.status in
         ('booked','pending_reconfirmation','checked_in','completed','no_show')) as taken
from slots s left join assignments a on a.slot_id = s.id
group by s.id, s.capacity;

-- ---------- attendance ----------
create table attendance (
  id                uuid primary key default gen_random_uuid(),
  assignment_id     uuid not null unique references assignments(id) on delete cascade,
  sign_in_at        timestamptz,
  sign_in_method    scan_method,
  sign_in_device    text,
  sign_in_late      boolean,                           -- computed at scan time vs slot start + grace
  sign_in_selfie    text,                              -- storage path (phase 3)
  sign_out_at       timestamptz,
  sign_out_method   scan_method,
  sign_out_device   text,
  flagged           boolean not null default false,
  flag_reason       text,                              -- 'manual entry', 'no sign-out', 'shared device', ...
  manual_entered_by uuid references staff(id),
  manual_entered_device uuid references desk_devices(id),
  note              text,
  created_at        timestamptz not null default now()
);

-- front-desk tablets/computers (they authenticate as devices, not people)
create table desk_devices (
  id           uuid primary key default gen_random_uuid(),
  hospital_id  uuid not null references hospitals(id) on delete cascade,
  name         text not null,                          -- "Reception tablet"
  secret_hash  text not null,                          -- store a hash, never the raw secret
  active       boolean not null default true,
  last_seen_at timestamptz,
  created_at   timestamptz not null default now()
);

-- ---------- money ----------
create table payments (
  id                uuid primary key default gen_random_uuid(),
  assignment_id     uuid not null unique references assignments(id),
  hospital_id       uuid not null references hospitals(id),
  roster_id         uuid not null references rosters(id),
  staff_id          uuid not null references staff(id),
  amount_ngn        integer not null check (amount_ngn >= 0),   -- snapshot of slot pay
  status            payment_status not null default 'pending',
  bank_name         text,                              -- snapshot at confirmation time
  account_number    text,
  account_name      text,
  confirmed_by      uuid references staff(id),
  confirmed_at      timestamptz,
  paid_at           timestamptz,
  payment_reference text,
  note              text,
  created_at        timestamptz not null default now()
);
create index on payments (hospital_id, status);
create index on payments (staff_id);

-- ---------- messaging & audit ----------
create table notifications (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references staff(id) on delete cascade,
  type       text not null,       -- 'access_approved','urgent_share','reconfirm_needed','slot_released',...
  payload    jsonb not null default '{}',
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index on notifications (staff_id, read_at);

create table audit_log (
  id             bigserial primary key,
  hospital_id    uuid references hospitals(id),
  actor_staff_id uuid references staff(id),
  action         text not null,    -- 'slot.update','access.suspend','attendance.manual',...
  entity         text not null,
  entity_id      uuid,
  details        jsonb not null default '{}',
  created_at     timestamptz not null default now()
);
create index on audit_log (hospital_id, created_at desc);

-- =============================================================================
-- SEED DATA (One Health Medical Centre). Edit before using.
-- =============================================================================
insert into professions (code,label,regulator) values
  ('medical_officer','Medical Officer (General)','MDCN'),
  ('pediatrician','Pediatrician','MDCN'),
  ('cardiologist','Cardiologist','MDCN'),
  ('obgyn','Obstetrician / Gynaecologist','MDCN'),
  ('surgeon','General Surgeon','MDCN'),
  ('nurse','Nurse / Midwife','NMCN'),
  ('lab_scientist','Medical Lab Scientist','MLSCN'),
  ('pharmacist','Pharmacist','PCN'),
  ('pharmacy_technician','Pharmacy Technician','PCN'),
  ('radiographer','Radiographer','RRBN'),
  ('other','Other','');

insert into hospitals (name, slug, invite_slug)
values ('One Health Medical Centre','onehealth', substr(md5(random()::text),1,8));

insert into rosters (hospital_id, name, slug, invite_slug, profession_codes)
select h.id, r.name, r.slug, substr(md5(random()::text || r.slug),1,8), r.codes
from hospitals h,
  (values
    ('Medical Officers','medical-officers', array['medical_officer']),
    ('Pediatrics','pediatrics',            array['pediatrician']),
    ('Cardiology','cardiology',            array['cardiologist']),
    ('Nursing','nursing',                  array['nurse']),
    ('Pharmacy','pharmacy',                array['pharmacist','pharmacy_technician']),
    ('Laboratory','laboratory',            array['lab_scientist']),
    ('Radiography','radiography',          array['radiographer'])
  ) as r(name, slug, codes)
where h.slug = 'onehealth';

-- Medical Officers units, taken from the existing Google Sheet.
-- Pay is NOT seeded: default_pay_ngn starts at 0 and the admin sets each unit's default
-- (and any per-slot override) inside the app. A slot with pay 0 must not be claimable.
insert into units (roster_id, name, duration_label, default_start, default_duration_minutes, default_pay_ngn, position)
select r.id, u.name, u.label, u.start::time, u.minutes, 0, u.pos
from rosters r,
  (values
    ('IPD',      '24h',     '08:00', 1440, 1),
    ('Floating', '24h',     '08:00', 1440, 2),
    ('OPD 1',    '24h',     '08:00', 1440, 3),
    ('OPD 2',    '9am–5pm', '09:00',  480, 4),
    ('OPD 3',    '10am–7pm','10:00',  540, 5),
    ('ER',       '24h',     '08:00', 1440, 6)
  ) as u(name, label, start, minutes, pos)
where r.slug = 'medical-officers';

-- After the first person registers, make them super admin, e.g.:
--   insert into hospital_roles (hospital_id, staff_id, role)
--   select h.id, '<their staff.id>', 'super_admin' from hospitals h where h.slug='onehealth';
