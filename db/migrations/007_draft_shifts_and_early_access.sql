-- Draft shifts and multi-doctor early access
--
-- New shifts start as drafts: only admins see them until they are published.
-- Releasing a draft (or an early-access shift) can target several active
-- roster doctors at once using the existing slot_targets table and the
-- 'targeted' visibility. Publishing to everyone switches the slot back to
-- 'broadcast' and clears its targets.

alter table slots
  add column if not exists is_draft boolean not null default false;

create index if not exists slots_draft_idx
  on slots (roster_id)
  where is_draft and cancelled_at is null;
