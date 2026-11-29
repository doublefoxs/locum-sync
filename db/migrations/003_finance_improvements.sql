alter table attendance
  add column if not exists manual_reason text,
  add column if not exists manual_approved_by uuid references staff(id),
  add column if not exists manual_approved_at timestamptz;

update attendance
set manual_reason = note
where manual_reason is null
  and note is not null
  and (sign_in_method = 'manual' or sign_out_method = 'manual');

alter table payments
  add column if not exists paid_by uuid references staff(id);

update payments
set paid_by = confirmed_by
where status = 'paid'
  and paid_by is null
  and confirmed_by is not null;

update attendance at
set manual_approved_by = p.confirmed_by,
    manual_approved_at = p.confirmed_at
from payments p
where p.assignment_id = at.assignment_id
  and p.status in ('confirmed', 'paid')
  and p.confirmed_by is not null
  and at.manual_approved_at is null
  and (at.sign_in_method = 'manual' or at.sign_out_method = 'manual');
