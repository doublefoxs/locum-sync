-- Off-roster doctors
--
-- A roster admin can record a doctor who worked a shift before that doctor has
-- an account. Those people live in `staff` as placeholders: auth_user_id is
-- null until they accept an invite and their profile is linked to a real login.

alter table staff alter column auth_user_id drop not null;

alter table staff add column if not exists is_placeholder boolean not null default false;
alter table staff add column if not exists invite_token text;
alter table staff add column if not exists invite_roster_id uuid references rosters(id);
alter table staff add column if not exists invite_sent_at timestamptz;
alter table staff add column if not exists invite_accepted_at timestamptz;
alter table staff add column if not exists invite_expires_at timestamptz;
alter table staff add column if not exists merged_into_staff_id uuid references staff(id);

-- Multiple null tokens are allowed by Postgres, so this only constrains live links.
create unique index if not exists staff_invite_token_key
  on staff (invite_token)
  where invite_token is not null;

create index if not exists staff_placeholder_idx
  on staff (is_placeholder)
  where is_placeholder;
