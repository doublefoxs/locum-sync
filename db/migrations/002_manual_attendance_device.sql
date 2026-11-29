alter table attendance
  add column if not exists manual_entered_device uuid references desk_devices(id);
