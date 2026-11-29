import { randomBytes, scryptSync } from "node:crypto";
import fs from "node:fs";
import { Pool } from "@neondatabase/serverless";

const envText = fs.readFileSync(".env", "utf8");
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }),
);

const pool = new Pool({ connectionString: env.DATABASE_URL });
const DEMO_PASSWORD = "DemoPass123!";
const DESK_SECRET = "demo-desk-secret";

const ids = {
  deskDevice: "d0000000-0000-4000-8000-000000000001",
  slotCheckedIn: "d0000000-0000-4000-8000-000000000002",
  slotToday: "d0000000-0000-4000-8000-000000000003",
  slotYesterday: "d0000000-0000-4000-8000-000000000004",
  slotManual: "d0000000-0000-4000-8000-000000000005",
  slotPaid: "d0000000-0000-4000-8000-000000000006",
  assignmentCheckedIn: "d0000000-0000-4000-8000-000000000007",
  assignmentToday: "d0000000-0000-4000-8000-000000000008",
  assignmentYesterday: "d0000000-0000-4000-8000-000000000009",
  assignmentManual: "d0000000-0000-4000-8000-000000000010",
  assignmentPaid: "d0000000-0000-4000-8000-000000000011",
  slotManualPending: "d0000000-0000-4000-8000-000000000012",
  slotQueried: "d0000000-0000-4000-8000-000000000013",
  slotExport: "d0000000-0000-4000-8000-000000000014",
  assignmentManualPending: "d0000000-0000-4000-8000-000000000015",
  assignmentQueried: "d0000000-0000-4000-8000-000000000016",
  assignmentExport: "d0000000-0000-4000-8000-000000000017",
  slotAwaitingLate: "d0000000-0000-4000-8000-000000000018",
  assignmentAwaitingLate: "d0000000-0000-4000-8000-000000000019",
  slotAwaitingOld: "d0000000-0000-4000-8000-000000000020",
  assignmentAwaitingOld: "d0000000-0000-4000-8000-000000000021",
};

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password.normalize("NFKC"), salt, 64, {
    N: 16384,
    r: 16,
    p: 1,
    maxmem: 128 * 16384 * 16 * 2,
  });
  return `${salt}:${key.toString("hex")}`;
}

function hashDeviceSecret(secret) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(secret, salt, 32).toString("hex")}`;
}

function dateKey(offsetDays) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

async function upsertAuthUser(email, name) {
  const found = await pool.query(
    "select id from neon_auth.user where lower(email) = lower($1)",
    [email],
  );
  let authId = found.rows[0]?.id;
  if (!authId) {
    const inserted = await pool.query(
      `insert into neon_auth.user (name, email, "emailVerified", "createdAt", "updatedAt")
       values ($1, $2, true, now(), now())
       returning id`,
      [name, email],
    );
    authId = inserted.rows[0].id;
  } else {
    await pool.query(
      `update neon_auth.user
       set name = $2, "emailVerified" = true, "updatedAt" = now()
       where id = $1`,
      [authId, name],
    );
  }

  await pool.query(
    `delete from neon_auth.account
     where "userId" = $1 and "providerId" = 'credential'`,
    [authId],
  );
  await pool.query(
    `insert into neon_auth.account
       (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
     values (gen_random_uuid(), $1::uuid, 'credential', $1::uuid, $2, now(), now())`,
    [authId, hashPassword(DEMO_PASSWORD)],
  );
  return authId;
}

async function upsertStaff(input) {
  const result = await pool.query(
    `insert into staff
       (auth_user_id, full_name, email, phone, profession_code, nysc_status,
        bank_name, account_number, account_name, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),now())
     on conflict (auth_user_id) do update set
       full_name = excluded.full_name,
       email = excluded.email,
       phone = excluded.phone,
       profession_code = excluded.profession_code,
       nysc_status = excluded.nysc_status,
       bank_name = excluded.bank_name,
       account_number = excluded.account_number,
       account_name = excluded.account_name,
       updated_at = now()
     returning id`,
    [
      input.authUserId,
      input.fullName,
      input.email,
      input.phone,
      input.professionCode,
      input.nyscStatus,
      input.bankName,
      input.accountNumber,
      input.accountName,
    ],
  );
  return result.rows[0].id;
}

const adminAuthId = await upsertAuthUser(
  "demo-admin@locumsync.test",
  "Demo Admin",
);
const unitAdminAuthId = await upsertAuthUser(
  "demo-unit-admin@locumsync.test",
  "Demo Unit Admin",
);
const staffAuthId = await upsertAuthUser(
  "demo-staff@locumsync.test",
  "Demo Staff",
);

const adminId = await upsertStaff({
  authUserId: adminAuthId,
  fullName: "Demo Admin",
  email: "demo-admin@locumsync.test",
  phone: "+2348010000001",
  professionCode: null,
  nyscStatus: "completed",
  bankName: null,
  accountNumber: null,
  accountName: null,
});
const unitAdminId = await upsertStaff({
  authUserId: unitAdminAuthId,
  fullName: "Demo Unit Admin",
  email: "demo-unit-admin@locumsync.test",
  phone: "+2348010000002",
  professionCode: null,
  nyscStatus: "completed",
  bankName: null,
  accountNumber: null,
  accountName: null,
});
const staffId = await upsertStaff({
  authUserId: staffAuthId,
  fullName: "Demo Staff",
  email: "demo-staff@locumsync.test",
  phone: "+2348010000003",
  professionCode: "medical_officer",
  nyscStatus: "completed",
  bankName: "Demo Bank",
  accountNumber: "0123456789",
  accountName: "Demo Staff",
});

const hospital = (
  await pool.query("select id from hospitals where slug = 'onehealth'")
).rows[0];
if (!hospital) throw new Error("One Health hospital not found");
const roster = (
  await pool.query(
    "select id from rosters where hospital_id = $1 and slug = 'medical-officers'",
    [hospital.id],
  )
).rows[0];
if (!roster) throw new Error("Medical Officers roster not found");

await pool.query(
  `insert into units
     (roster_id, name, duration_label, default_start, default_duration_minutes, default_pay_ngn, position)
   values ($1,'IPD','24h','08:00',1440,45000,1),
          ($1,'OPD 2','9am–5pm','09:00',480,25000,4)
   on conflict (roster_id, name) do update set
     default_pay_ngn = excluded.default_pay_ngn,
     duration_label = excluded.duration_label,
     default_start = excluded.default_start,
     default_duration_minutes = excluded.default_duration_minutes`,
  [roster.id],
);
const unitRows = (
  await pool.query(
    "select id, name from units where roster_id = $1 and name = any($2::text[])",
    [roster.id, ["IPD", "OPD 2"]],
  )
).rows;
const unitIds = Object.fromEntries(unitRows.map((row) => [row.name, row.id]));

await pool.query("delete from hospital_roles where role = 'finance'");
await pool.query("delete from hospital_roles where staff_id = any($1::uuid[])", [
  [adminId, unitAdminId],
]);
await pool.query(
  `insert into hospital_roles (hospital_id, staff_id, role)
   values ($1,$2,'super_admin')`,
  [hospital.id, adminId],
);

await pool.query(
  `insert into roster_access
     (roster_id, staff_id, role_on_roster, status, requested_at, responded_at)
    values ($1,$2,'roster_admin','active',now(),now()),
           ($1,$3,'roster_admin','active',now(),now()),
           ($1,$4,'member','active',now(),now())
    on conflict (roster_id, staff_id) do update set
      role_on_roster = excluded.role_on_roster,
      status = excluded.status,
      responded_at = now()`,
  [roster.id, adminId, unitAdminId, staffId],
);

const launchSlugs = (env.LAUNCH_ROSTER_SLUGS ?? "medical-officers")
  .split(",")
  .map((slug) => slug.trim())
  .filter(Boolean);
const launchRosters = (
  await pool.query(
    `select id, slug from rosters
     where hospital_id = $1 and archived_at is null and slug = any($2::text[])
     order by name`,
    [hospital.id, launchSlugs],
  )
).rows;

for (const launchRoster of launchRosters) {
  await pool.query(
    `insert into roster_access
       (roster_id, staff_id, role_on_roster, status, requested_at, responded_at)
     values ($1,$2,'roster_admin','active',now(),now()),
            ($1,$3,'roster_admin','active',now(),now())
     on conflict (roster_id, staff_id) do update set
       role_on_roster = excluded.role_on_roster,
       status = excluded.status,
       responded_at = now()`,
    [launchRoster.id, adminId, unitAdminId],
  );

  if (launchRoster.slug === "medical-officers") continue;
  await pool.query(
    `insert into units
       (roster_id, name, duration_label, default_start, default_duration_minutes, default_pay_ngn, position)
     values ($1,'General','24h','08:00',1440,40000,1),
            ($1,'On-call','12h','20:00',720,30000,2)
     on conflict (roster_id, name) do update set
       default_pay_ngn = excluded.default_pay_ngn,
       duration_label = excluded.duration_label,
       default_start = excluded.default_start,
       default_duration_minutes = excluded.default_duration_minutes,
       position = excluded.position`,
    [launchRoster.id],
  );
}

const assignmentIds = [
  ids.assignmentCheckedIn,
  ids.assignmentToday,
  ids.assignmentYesterday,
  ids.assignmentManual,
  ids.assignmentPaid,
  ids.assignmentManualPending,
  ids.assignmentQueried,
  ids.assignmentExport,
  ids.assignmentAwaitingLate,
  ids.assignmentAwaitingOld,
];
const slotIds = [
  ids.slotCheckedIn,
  ids.slotToday,
  ids.slotYesterday,
  ids.slotManual,
  ids.slotPaid,
  ids.slotManualPending,
  ids.slotQueried,
  ids.slotExport,
  ids.slotAwaitingLate,
  ids.slotAwaitingOld,
];
await pool.query("delete from payments where assignment_id = any($1::uuid[])", [
  assignmentIds,
]);
await pool.query("delete from attendance where assignment_id = any($1::uuid[])", [
  assignmentIds,
]);
await pool.query("delete from assignments where id = any($1::uuid[])", [
  assignmentIds,
]);
await pool.query("delete from slots where id = any($1::uuid[])", [slotIds]);
await pool.query("delete from desk_devices where id = $1", [ids.deskDevice]);

await pool.query(
  `insert into desk_devices (id, hospital_id, name, secret_hash, active, last_seen_at)
   values ($1,$2,'Demo Reception Tablet',$3,true,now())`,
  [ids.deskDevice, hospital.id, hashDeviceSecret(DESK_SECRET)],
);

const today = dateKey(0);
const yesterday = dateKey(-1);
const manualDay = dateKey(-2);
const paidDay = dateKey(-3);
const manualPendingDay = dateKey(-4);
const queriedDay = dateKey(-5);
const exportDay = dateKey(-6);
const awaitingLateDay = dateKey(-5);
const awaitingOldDay = dateKey(-30);
const attendanceTimes = {
  yesterdayIn: `${yesterday}T08:05:00Z`,
  yesterdayOut: `${yesterday}T16:02:00Z`,
  manualIn: `${manualDay}T09:20:00Z`,
  manualOut: `${manualDay}T17:10:00Z`,
  paidIn: `${paidDay}T08:04:00Z`,
  paidOut: `${paidDay}T16:01:00Z`,
  manualPendingIn: `${manualPendingDay}T09:15:00Z`,
  manualPendingOut: `${manualPendingDay}T17:05:00Z`,
  queriedIn: `${queriedDay}T08:06:00Z`,
  queriedOut: `${queriedDay}T16:04:00Z`,
  exportIn: `${exportDay}T08:03:00Z`,
  exportOut: `${exportDay}T16:00:00Z`,
  awaitingLateIn: `${awaitingLateDay}T09:35:00Z`,
  awaitingLateOut: `${awaitingLateDay}T17:05:00Z`,
  awaitingOldIn: `${awaitingOldDay}T08:06:00Z`,
  awaitingOldOut: `${awaitingOldDay}T16:03:00Z`,
};
const slots = [
  {
    id: ids.slotCheckedIn,
    unit: "OPD 2",
    date: today,
    start: "08:00:00Z",
    end: "12:00:00Z",
    pay: 25000,
  },
  {
    id: ids.slotToday,
    unit: "IPD",
    date: today,
    start: "13:00:00Z",
    end: "17:00:00Z",
    pay: 45000,
  },
  {
    id: ids.slotYesterday,
    unit: "IPD",
    date: yesterday,
    start: "08:00:00Z",
    end: "16:00:00Z",
    pay: 45000,
  },
  {
    id: ids.slotManual,
    unit: "OPD 2",
    date: manualDay,
    start: "09:00:00Z",
    end: "17:00:00Z",
    pay: 25000,
  },
  {
    id: ids.slotPaid,
    unit: "IPD",
    date: paidDay,
    start: "08:00:00Z",
    end: "16:00:00Z",
    pay: 45000,
  },
  {
    id: ids.slotManualPending,
    unit: "OPD 2",
    date: manualPendingDay,
    start: "09:00:00Z",
    end: "17:00:00Z",
    pay: 25000,
  },
  {
    id: ids.slotQueried,
    unit: "IPD",
    date: queriedDay,
    start: "08:00:00Z",
    end: "16:00:00Z",
    pay: 45000,
  },
  {
    id: ids.slotExport,
    unit: "IPD",
    date: exportDay,
    start: "08:00:00Z",
    end: "16:00:00Z",
    pay: 45000,
  },
  {
    id: ids.slotAwaitingLate,
    unit: "OPD 2",
    date: awaitingLateDay,
    start: "09:00:00Z",
    end: "17:00:00Z",
    pay: 30000,
  },
  {
    id: ids.slotAwaitingOld,
    unit: "IPD",
    date: awaitingOldDay,
    start: "08:00:00Z",
    end: "16:00:00Z",
    pay: 40000,
  },
];

for (const slot of slots) {
  await pool.query(
    `insert into slots
       (id, roster_id, unit_id, slot_date, start_at, end_at, pay_ngn, capacity, visibility, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,1,'broadcast',$8)`,
    [
      slot.id,
      roster.id,
      unitIds[slot.unit],
      slot.date,
      `${slot.date}T${slot.start}`,
      `${slot.date}T${slot.end}`,
      slot.pay,
      adminId,
    ],
  );
}

const assignments = [
  { id: ids.assignmentCheckedIn, slot: ids.slotCheckedIn, status: "checked_in" },
  { id: ids.assignmentToday, slot: ids.slotToday, status: "booked" },
  { id: ids.assignmentYesterday, slot: ids.slotYesterday, status: "completed" },
  { id: ids.assignmentManual, slot: ids.slotManual, status: "completed" },
  { id: ids.assignmentPaid, slot: ids.slotPaid, status: "completed" },
  { id: ids.assignmentManualPending, slot: ids.slotManualPending, status: "completed" },
  { id: ids.assignmentQueried, slot: ids.slotQueried, status: "completed" },
  { id: ids.assignmentExport, slot: ids.slotExport, status: "completed" },
  { id: ids.assignmentAwaitingLate, slot: ids.slotAwaitingLate, status: "completed" },
  { id: ids.assignmentAwaitingOld, slot: ids.slotAwaitingOld, status: "completed" },
];
for (const assignment of assignments) {
  await pool.query(
    `insert into assignments
       (id, slot_id, staff_id, status, claimed_at, slot_version_confirmed)
     values ($1,$2,$3,$4,now(),1)`,
    [assignment.id, assignment.slot, staffId, assignment.status],
  );
}

const nowIso = new Date().toISOString();
const checkedInIso = new Date(Date.now() - 15 * 60_000).toISOString();
const attendanceRows = [
  {
    assignmentId: ids.assignmentCheckedIn,
    signInAt: checkedInIso,
    signInMethod: "qr",
    signInDevice: ids.deskDevice,
    signInLate: false,
    signOutAt: null,
    signOutMethod: null,
    signOutDevice: null,
    flagged: false,
    flagReason: null,
    manualEnteredBy: null,
    manualEnteredDevice: null,
    manualReason: null,
    manualApprovedBy: null,
    manualApprovedAt: null,
    note: null,
  },
  {
    assignmentId: ids.assignmentYesterday,
    signInAt: attendanceTimes.yesterdayIn,
    signInMethod: "qr",
    signInDevice: ids.deskDevice,
    signInLate: false,
    signOutAt: attendanceTimes.yesterdayOut,
    signOutMethod: "qr",
    signOutDevice: ids.deskDevice,
    flagged: false,
    flagReason: null,
    manualEnteredBy: null,
    manualEnteredDevice: null,
    manualReason: null,
    manualApprovedBy: null,
    manualApprovedAt: null,
    note: null,
  },
  {
    assignmentId: ids.assignmentManual,
    signInAt: attendanceTimes.manualIn,
    signInMethod: "manual",
    signInDevice: null,
    signInLate: true,
    signOutAt: attendanceTimes.manualOut,
    signOutMethod: "manual",
    signOutDevice: null,
    flagged: true,
    flagReason: "manual entry",
    manualEnteredBy: adminId,
    manualEnteredDevice: ids.deskDevice,
    manualReason: "Front desk entered both times",
    manualApprovedBy: adminId,
    manualApprovedAt: nowIso,
    note: "Front desk entered both times",
  },
  {
    assignmentId: ids.assignmentPaid,
    signInAt: attendanceTimes.paidIn,
    signInMethod: "qr",
    signInDevice: ids.deskDevice,
    signInLate: false,
    signOutAt: attendanceTimes.paidOut,
    signOutMethod: "qr",
    signOutDevice: ids.deskDevice,
    flagged: false,
    flagReason: null,
    manualEnteredBy: null,
    manualEnteredDevice: null,
    manualReason: null,
    manualApprovedBy: null,
    manualApprovedAt: null,
    note: null,
  },
  {
    assignmentId: ids.assignmentManualPending,
    signInAt: attendanceTimes.manualPendingIn,
    signInMethod: "manual",
    signInDevice: null,
    signInLate: true,
    signOutAt: attendanceTimes.manualPendingOut,
    signOutMethod: "manual",
    signOutDevice: null,
    flagged: true,
    flagReason: "manual entry",
    manualEnteredBy: adminId,
    manualEnteredDevice: ids.deskDevice,
    manualReason: "Camera failed at front desk",
    manualApprovedBy: null,
    manualApprovedAt: null,
    note: "Camera failed at front desk",
  },
  {
    assignmentId: ids.assignmentQueried,
    signInAt: attendanceTimes.queriedIn,
    signInMethod: "qr",
    signInDevice: ids.deskDevice,
    signInLate: false,
    signOutAt: attendanceTimes.queriedOut,
    signOutMethod: "qr",
    signOutDevice: ids.deskDevice,
    flagged: false,
    flagReason: null,
    manualEnteredBy: null,
    manualEnteredDevice: null,
    manualReason: null,
    manualApprovedBy: null,
    manualApprovedAt: null,
    note: null,
  },
  {
    assignmentId: ids.assignmentExport,
    signInAt: attendanceTimes.exportIn,
    signInMethod: "qr",
    signInDevice: ids.deskDevice,
    signInLate: false,
    signOutAt: attendanceTimes.exportOut,
    signOutMethod: "qr",
    signOutDevice: ids.deskDevice,
    flagged: false,
    flagReason: null,
    manualEnteredBy: null,
    manualEnteredDevice: null,
    manualReason: null,
    manualApprovedBy: null,
    manualApprovedAt: null,
    note: null,
  },
  {
    assignmentId: ids.assignmentAwaitingLate,
    signInAt: attendanceTimes.awaitingLateIn,
    signInMethod: "qr",
    signInDevice: ids.deskDevice,
    signInLate: true,
    signOutAt: attendanceTimes.awaitingLateOut,
    signOutMethod: "qr",
    signOutDevice: ids.deskDevice,
    flagged: false,
    flagReason: null,
    manualEnteredBy: null,
    manualEnteredDevice: null,
    manualReason: null,
    manualApprovedBy: null,
    manualApprovedAt: null,
    note: null,
  },
  {
    assignmentId: ids.assignmentAwaitingOld,
    signInAt: attendanceTimes.awaitingOldIn,
    signInMethod: "qr",
    signInDevice: ids.deskDevice,
    signInLate: false,
    signOutAt: attendanceTimes.awaitingOldOut,
    signOutMethod: "qr",
    signOutDevice: ids.deskDevice,
    flagged: false,
    flagReason: null,
    manualEnteredBy: null,
    manualEnteredDevice: null,
    manualReason: null,
    manualApprovedBy: null,
    manualApprovedAt: null,
    note: null,
  },
];

for (const row of attendanceRows) {
  await pool.query(
    `insert into attendance
       (assignment_id, sign_in_at, sign_in_method, sign_in_device, sign_in_late,
        sign_out_at, sign_out_method, sign_out_device, flagged, flag_reason,
        manual_entered_by, manual_entered_device, manual_reason,
        manual_approved_by, manual_approved_at, note)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      row.assignmentId,
      row.signInAt,
      row.signInMethod,
      row.signInDevice,
      row.signInLate,
      row.signOutAt,
      row.signOutMethod,
      row.signOutDevice,
      row.flagged,
      row.flagReason,
      row.manualEnteredBy,
      row.manualEnteredDevice,
      row.manualReason,
      row.manualApprovedBy,
      row.manualApprovedAt,
      row.note,
    ],
  );
}

const paymentRows = [
  {
    assignmentId: ids.assignmentYesterday,
    amountNgn: 45000,
    status: "pending",
    confirmedBy: null,
    confirmedAt: null,
    paidBy: null,
    paidAt: null,
    note: null,
  },
  {
    assignmentId: ids.assignmentManual,
    amountNgn: 25000,
    status: "confirmed",
    confirmedBy: adminId,
    confirmedAt: nowIso,
    paidBy: null,
    paidAt: null,
    note: "Manual attendance checked",
  },
  {
    assignmentId: ids.assignmentPaid,
    amountNgn: 45000,
    status: "paid",
    confirmedBy: adminId,
    confirmedAt: nowIso,
    paidBy: adminId,
    paidAt: nowIso,
    note: "Demo payment batch",
    accountName: "Other Account",
  },
  {
    assignmentId: ids.assignmentManualPending,
    amountNgn: 25000,
    status: "pending",
    confirmedBy: null,
    confirmedAt: null,
    paidBy: null,
    paidAt: null,
    note: null,
  },
  {
    assignmentId: ids.assignmentQueried,
    amountNgn: 45000,
    status: "disputed",
    confirmedBy: null,
    confirmedAt: null,
    paidBy: null,
    paidAt: null,
    note: "Please confirm the sign-out time.",
  },
  {
    assignmentId: ids.assignmentExport,
    amountNgn: 50000,
    status: "confirmed",
    confirmedBy: adminId,
    confirmedAt: nowIso,
    paidBy: null,
    paidAt: null,
    note: null,
  },
  {
    assignmentId: ids.assignmentAwaitingLate,
    amountNgn: 35000,
    status: "pending",
    confirmedBy: null,
    confirmedAt: null,
    paidBy: null,
    paidAt: null,
    note: "Late sign-in awaiting review",
  },
  {
    assignmentId: ids.assignmentAwaitingOld,
    amountNgn: 40000,
    status: "pending",
    confirmedBy: null,
    confirmedAt: null,
    paidBy: null,
    paidAt: null,
    note: "Awaiting review from previous month",
  },
];

for (const row of paymentRows) {
  await pool.query(
    `insert into payments
       (assignment_id, hospital_id, roster_id, staff_id, amount_ngn, status,
        bank_name, account_number, account_name, confirmed_by, confirmed_at,
        paid_by, paid_at, payment_reference, note, created_at)
      values ($1,$2,$3,$4,$5,$6,'Demo Bank','0123456789',$12,$7,$8,$9,$10,null,$11,$13)`,

    [
      row.assignmentId,
      hospital.id,
      roster.id,
      staffId,
      row.amountNgn,
      row.status,
      row.confirmedBy,
      row.confirmedAt,
      row.paidBy,
      row.paidAt,
      row.note,
      row.accountName ?? "Demo Staff",
      nowIso,
    ],
  );
}

console.log("Demo seed complete");
console.log("Super admin: demo-admin@locumsync.test / DemoPass123!");
console.log("Unit admin:  demo-unit-admin@locumsync.test / DemoPass123!");
console.log("Staff:       demo-staff@locumsync.test / DemoPass123!");
console.log(`Desk device ID: ${ids.deskDevice}`);
console.log(`Desk secret: ${DESK_SECRET}`);
await pool.end();
