import { z } from "zod";
import { requireAuth } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { many, tx, type DbClient } from "../lib/db.js";
import {
  financeCsv,
  financeDefaultRange,
  financeIsDateKey,
  financeMonthRange,
  type FinanceCsvRow,
  type FinanceDateRange,
} from "../lib/finance.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import { notify } from "../lib/notifications.js";
import {
  canAccessPayment,
  requirePaymentAccess,
  resolveStaff,
  type PaymentAccess,
} from "../lib/permissions.js";

const monthSchema = z
  .string()
  .regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/, "Invalid month");
const dateKeySchema = z
  .string()
  .refine(financeIsDateKey, "Invalid date");
const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Invalid id");
const actionSchema = z.enum([
  "confirm",
  "query",
  "requeue",
  "mark_paid",
  "undo_paid",
]);
const updateSchema = z.object({
  action: actionSchema,
  paymentReference: z.string().trim().max(80).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});
const bulkSchema = z.object({
  action: z.enum(["confirm", "mark_paid"]),
  ids: z.array(uuid).min(1).max(200),
  note: z.string().trim().max(500).nullable().optional(),
});

type FinanceRow = {
  id: string;
  hospital_id: string;
  roster_id: string;
  staff_id: string;
  assignment_id: string;
  amount_ngn: number;
  status: string;
  bank_name: string | null;
  account_number: string | null;
  account_name: string | null;
  payment_reference: string | null;
  note: string | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
  paid_by: string | null;
  paid_at: string | null;
  staff_name: string;
  profession_code: string | null;
  phone: string | null;
  roster_name: string;
  unit_name: string;
  slot_date: string;
  start_at: string;
  end_at: string;
  sign_in_at: string | null;
  sign_out_at: string | null;
  sign_in_method: string | null;
  sign_out_method: string | null;
  flagged: boolean;
  flag_reason: string | null;
  sign_in_device_name: string | null;
  sign_out_device_name: string | null;
  manual_reason: string | null;
  manual_entered_by_name: string | null;
  manual_entered_device_name: string | null;
  manual_approved_at: string | null;
  manual_approved_by_name: string | null;
  confirmed_by_name: string | null;
  paid_by_name: string | null;
  slot_pay_ngn: number;
  grace_minutes: number;
  timezone: string;
};

type PaymentDetail = {
  id: string;
  hospital_id: string;
  roster_id: string;
  staff_id: string;
  assignment_id: string;
  amount_ngn: number;
  status: string;
  payment_reference: string | null;
  note: string | null;
  staff_name: string;
  roster_name: string;
  unit_name: string;
  sign_in_method: string | null;
  sign_out_method: string | null;
  manual_approved_at: string | null;
};

type PaymentAction = z.infer<typeof actionSchema>;

function toIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function queryOne<T>(
  client: DbClient,
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const result = await client.query(text, params);
  return (result.rows[0] as T | undefined) ?? null;
}

function requirePaymentAuthority(access: PaymentAccess): void {
  if (!access.superAdmin) {
    throw new HttpError(403, "Super admin access required for payments.", "FORBIDDEN");
  }
}

function parseDateRange(url: URL): FinanceDateRange {
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");
  if (fromParam || toParam) {
    if (!fromParam || !toParam) {
      throw new HttpError(400, "Both from and to dates are required.", "INVALID_RANGE");
    }
    const from = parseBody(dateKeySchema, fromParam);
    const to = parseBody(dateKeySchema, toParam);
    if (from > to) {
      throw new HttpError(400, "Start date must be before end date.", "INVALID_RANGE");
    }
    return { from, to };
  }

  const month = url.searchParams.get("month");
  if (month) {
    return financeMonthRange(parseBody(monthSchema, month));
  }

  return financeDefaultRange();
}

async function loadRows(
  access: PaymentAccess,
  range: FinanceDateRange,
): Promise<FinanceRow[]> {
  return many<FinanceRow>(
    `select p.id, p.hospital_id, p.roster_id, p.staff_id, p.assignment_id,
            p.amount_ngn, p.status,
            p.bank_name, p.account_number, p.account_name, p.payment_reference,
            p.note, p.confirmed_by, p.confirmed_at, p.paid_by, p.paid_at,
            st.full_name as staff_name, st.profession_code, st.phone,
            r.name as roster_name, u.name as unit_name,
            s.slot_date::text as slot_date, s.start_at, s.end_at,
            at.sign_in_at, at.sign_out_at, at.sign_in_method, at.sign_out_method,
            coalesce(at.flagged, false) as flagged, at.flag_reason,
            at.manual_reason, at.manual_approved_at,
            din.name as sign_in_device_name, dout.name as sign_out_device_name,
            ab.full_name as manual_entered_by_name,
            dd.name as manual_entered_device_name,
            aa.full_name as manual_approved_by_name,
            cb.full_name as confirmed_by_name, pb.full_name as paid_by_name,
            s.pay_ngn as slot_pay_ngn, h.grace_minutes, h.timezone
     from payments p
     join hospitals h on h.id = p.hospital_id
     join staff st on st.id = p.staff_id
     join rosters r on r.id = p.roster_id
     join assignments a on a.id = p.assignment_id
     join slots s on s.id = a.slot_id
     join units u on u.id = s.unit_id
     left join attendance at on at.assignment_id = a.id
     left join desk_devices din on din.id::text = at.sign_in_device
     left join desk_devices dout on dout.id::text = at.sign_out_device
     left join staff ab on ab.id = at.manual_entered_by
     left join staff aa on aa.id = at.manual_approved_by
     left join staff cb on cb.id = p.confirmed_by
     left join staff pb on pb.id = p.paid_by
     left join desk_devices dd on dd.id = at.manual_entered_device
      where (p.hospital_id = any($1::uuid[]) or p.roster_id = any($4::uuid[]))
         and s.slot_date >= $2::date
         and s.slot_date <= $3::date
       order by s.slot_date desc, st.full_name asc`,
    [access.hospitalIds, range.from, range.to, access.rosterIds],

  );
}

function publicRow(row: FinanceRow, access: PaymentAccess) {
  return {
    id: row.id,
    hospitalId: row.hospital_id,
    rosterId: row.roster_id,
    staffId: row.staff_id,
    assignmentId: row.assignment_id,
    staffName: row.staff_name,
    professionCode: row.profession_code,
    phone: row.phone,
    rosterName: row.roster_name,
    unitName: row.unit_name,
    slotDate: row.slot_date,
    startTime: new Date(row.start_at).toISOString(),
    endTime: new Date(row.end_at).toISOString(),
    amountNgn: row.amount_ngn,
    status: row.status,
    bankName: access.superAdmin ? row.bank_name : null,
    accountName: access.superAdmin ? row.account_name : null,
    accountNumber: access.superAdmin ? row.account_number : null,
    paymentReference: access.superAdmin ? row.payment_reference : null,
    note: row.note,
    confirmedBy: row.confirmed_by,
    confirmedByName: row.confirmed_by_name,
    confirmedAt: toIso(row.confirmed_at),
    paidBy: row.paid_by,
    paidByName: row.paid_by_name,
    paidAt: toIso(row.paid_at),
    signInAt: toIso(row.sign_in_at),
    signOutAt: toIso(row.sign_out_at),
    signInMethod: row.sign_in_method,
    signOutMethod: row.sign_out_method,
    signInDeviceName: row.sign_in_device_name,
    signOutDeviceName: row.sign_out_device_name,
    manualEntry:
      row.sign_in_method === "manual" || row.sign_out_method === "manual",
    manualReason: row.manual_reason,
    manualEnteredByName: row.manual_entered_by_name,
    manualEnteredDeviceName: row.manual_entered_device_name,
    manualApprovedAt: toIso(row.manual_approved_at),
    manualApprovedByName: row.manual_approved_by_name,
    slotPayNgn: row.slot_pay_ngn,
    graceMinutes: row.grace_minutes,
    customPay: row.amount_ngn !== row.slot_pay_ngn,
    timezone: row.timezone,
    flagged: Boolean(row.flagged),
    flagReason: row.flag_reason,
  };
}

export async function getFinanceShifts(
  req: Request,
  url: URL,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const range = parseDateRange(url);
  const access = await requirePaymentAccess(staff.id);
  const rows = await loadRows(access, range);
  const payments = rows.map((row) => publicRow(row, access));

  const total = (status: string) => ({
    count: payments.filter((row) => row.status === status).length,
    totalNgn: payments
      .filter((row) => row.status === status)
      .reduce((sum, row) => sum + row.amountNgn, 0),
  });

  return json({
    range,
    summary: {
      pending: total("pending"),
      confirmed: total("confirmed"),
      queried: total("disputed"),
      paid: total("paid"),
    },
    payments,
  });
}

const accountabilityScopeSchema = z.enum(["checked_in", "booked"]);

type AccountabilityRow = {
  slot_id: string;
  roster_name: string;
  unit_name: string;
  slot_date: string;
  start_at: string;
  end_at: string;
  slot_pay_ngn: number;
  capacity: number;
  is_draft: boolean;
  visibility: string;
  taken: number | string;
  assignment_id: string | null;
  assignment_status: string | null;
  staff_name: string | null;
  profession_code: string | null;
  phone: string | null;
  is_placeholder: boolean | null;
  sign_in_at: string | null;
  sign_out_at: string | null;
  sign_in_method: string | null;
  sign_out_method: string | null;
};

function shiftStatusLabel(row: { is_draft: boolean; taken: number | string; capacity: number }): string {
  if (row.is_draft) return "Draft";
  const taken = Number(row.taken ?? 0);
  if (taken >= row.capacity) return "Filled";
  if (taken > 0) return "Partially filled";
  return "Needs cover";
}

function cameLabel(row: { sign_in_at: string | null; assignment_status: string | null }): string {
  if (!row.assignment_status) return "No booking";
  if (row.sign_in_at) return "Checked in";
  if (row.assignment_status === "no_show") return "No show";
  if (row.assignment_status === "completed") return "Completed";
  if (row.assignment_status === "pending_reconfirmation") return "Awaiting confirmation";
  return "Not checked in";
}

function csvLine(values: Array<unknown>): string {
  return values
    .map((value) => {
      const text = value === null || value === undefined ? "" : String(value);
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    })
    .join(",");
}

export async function exportAccountabilityShifts(
  req: Request,
  url: URL,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const range = parseDateRange(url);
  const access = await requirePaymentAccess(staff.id);
  const scope = parseBody(
    accountabilityScopeSchema,
    url.searchParams.get("scope") ?? "booked",
  );
  const rosterIdParam = url.searchParams.get("rosterId");
  const rosterId =
    rosterIdParam && uuid.safeParse(rosterIdParam).success ? rosterIdParam : null;

  const rows = await many<AccountabilityRow>(
    `select s.id as slot_id, r.name as roster_name, u.name as unit_name,
            s.slot_date::text as slot_date, s.start_at, s.end_at,
            s.pay_ngn as slot_pay_ngn, s.capacity, s.is_draft, s.visibility,
            coalesce(sf.taken, 0)::int as taken,
            a.id as assignment_id, a.status as assignment_status,
            st.full_name as staff_name, st.profession_code, st.phone,
            st.is_placeholder,
            at.sign_in_at, at.sign_out_at, at.sign_in_method, at.sign_out_method
     from slots s
     join rosters r on r.id = s.roster_id
     join units u on u.id = s.unit_id
     left join slot_fill sf on sf.slot_id = s.id
     left join assignments a
       on a.slot_id = s.id
      and a.status in ('booked','pending_reconfirmation','checked_in','completed','no_show')
     left join staff st on st.id = a.staff_id
     left join attendance at on at.assignment_id = a.id
     where (r.hospital_id = any($1::uuid[]) or s.roster_id = any($4::uuid[]))
       and s.slot_date >= $2::date
       and s.slot_date <= $3::date
       and s.cancelled_at is null
       and ($5::uuid is null or s.roster_id = $5::uuid)
     order by s.slot_date asc, r.name asc, u.name asc, st.full_name asc nulls last, s.start_at asc`,
    [access.hospitalIds, range.from, range.to, access.rosterIds, rosterId],
  );

  const out: string[] = [
    csvLine([
      "Date",
      "Roster",
      "Unit",
      "Shift status",
      "Visibility",
      "Draft",
      "Capacity",
      "Seats taken",
      "Start",
      "End",
      "Doctor",
      "Doctor type",
      "Profession",
      "Phone",
      "Assignment status",
      "Came?",
      "Sign in",
      "Sign out",
      "Sign-in method",
      "Sign-out method",
      "Expected pay (NGN)",
    ]),
  ];

  const emittedSlot = new Set<string>();
  for (const row of rows) {
    const hasAssignment = Boolean(row.assignment_id);
    const checkedIn = Boolean(row.sign_in_at);
    if (scope === "checked_in" && hasAssignment && !checkedIn) continue;

    if (hasAssignment) {
      emittedSlot.add(row.slot_id);
      out.push(
        csvLine([
          row.slot_date,
          row.roster_name,
          row.unit_name,
          shiftStatusLabel(row),
          row.visibility === "targeted" ? "Targeted (early access)" : "All doctors",
          row.is_draft ? "Yes" : "No",
          row.capacity,
          Number(row.taken ?? 0),
          toIso(row.start_at) ?? "",
          toIso(row.end_at) ?? "",
          row.staff_name ?? "",
          row.is_placeholder ? "Added manually" : "Account",
          row.profession_code ?? "",
          row.phone ?? "",
          row.assignment_status ?? "",
          cameLabel(row),
          toIso(row.sign_in_at) ?? "",
          toIso(row.sign_out_at) ?? "",
          row.sign_in_method ?? "",
          row.sign_out_method ?? "",
          row.slot_pay_ngn,
        ]),
      );
      continue;
    }

    if (emittedSlot.has(row.slot_id)) continue;
    emittedSlot.add(row.slot_id);
    out.push(
      csvLine([
        row.slot_date,
        row.roster_name,
        row.unit_name,
        shiftStatusLabel(row),
        row.visibility === "targeted" ? "Targeted (early access)" : "All doctors",
        row.is_draft ? "Yes" : "No",
        row.capacity,
        Number(row.taken ?? 0),
        toIso(row.start_at) ?? "",
        toIso(row.end_at) ?? "",
        "",
        "",
        "",
        "",
        "",
        "No booking",
        "",
        "",
        "",
        "",
        row.slot_pay_ngn,
      ]),
    );
  }

  // Also emit slot-only rows for slots that had assignments but none matched scope (e.g. checked_in scope).
  // The query returns one row per assignment; slots with no assignments were emitted above.
  // Slots with assignments but filtered out by scope need a slot-only row if not emitted.
  // We can do a second pass: collect all slot keys seen in raw rows and add missing.
  const allSlots = new Map<string, AccountabilityRow>();
  for (const row of rows) if (!allSlots.has(row.slot_id)) allSlots.set(row.slot_id, row);
  for (const [slotId, row] of allSlots) {
    if (emittedSlot.has(slotId)) continue;
    emittedSlot.add(slotId);
    out.push(
      csvLine([
        row.slot_date,
        row.roster_name,
        row.unit_name,
        shiftStatusLabel(row),
        row.visibility === "targeted" ? "Targeted (early access)" : "All doctors",
        row.is_draft ? "Yes" : "No",
        row.capacity,
        Number(row.taken ?? 0),
        toIso(row.start_at) ?? "",
        toIso(row.end_at) ?? "",
        "",
        "",
        "",
        "",
        "",
        "No matching booking",
        "",
        "",
        "",
        "",
        row.slot_pay_ngn,
      ]),
    );
  }

  return new Response(out.join("\r\n"), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="locum-sync-accountability-${scope}-${range.from}-to-${range.to}.csv"`,
      "cache-control": "no-store",
    },
  });
}

export async function exportFinanceShifts(
  req: Request,
  url: URL,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const range = parseDateRange(url);
  const access = await requirePaymentAccess(staff.id);
  requirePaymentAuthority(access);
  const rows = (await loadRows(access, range)).filter(
    (row) => row.status === "confirmed" && !row.paid_at,
  );

  const csvRows: FinanceCsvRow[] = rows.map((row) => ({
    id: row.id,
    staffName: row.staff_name,
    profession: row.profession_code,
    phone: row.phone,
    rosterName: row.roster_name,
    unitName: row.unit_name,
    slotDate: row.slot_date,
    startTime: new Date(row.start_at).toISOString(),
    endTime: new Date(row.end_at).toISOString(),
    amountNgn: row.amount_ngn,
    status: row.status,
    signInAt: toIso(row.sign_in_at),
    signOutAt: toIso(row.sign_out_at),
    flagged: Boolean(row.flagged),
    flagReason: row.flag_reason,
    bankName: row.bank_name,
    accountName: row.account_name,
    accountNumber: row.account_number,
    paymentReference: row.payment_reference,
    note: row.note,
    confirmedAt: toIso(row.confirmed_at),
    paidAt: toIso(row.paid_at),
  }));

  return new Response(financeCsv(csvRows), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="locum-sync-payments-${range.from}-to-${range.to}.csv"`,
      "cache-control": "no-store",
    },
  });
}

function isManualEntry(payment: PaymentDetail): boolean {
  return (
    payment.sign_in_method === "manual" || payment.sign_out_method === "manual"
  );
}

function normalizedNote(note: string | null | undefined): string | null {
  const value = note?.trim() ?? "";
  return value.length > 0 ? value : null;
}

function requireNote(action: PaymentAction, note: string | null): void {
  if ((action === "query" || action === "undo_paid") && !note) {
    throw new HttpError(
      400,
      action === "query"
        ? "Add a note so the admin knows what to check."
        : "Add a note explaining why the paid status is being undone.",
      "NOTE_REQUIRED",
    );
  }
}

async function loadPaymentForUpdate(
  client: DbClient,
  paymentId: string,
): Promise<PaymentDetail> {
  const payment = await queryOne<PaymentDetail>(
    client,
    `select p.id, p.hospital_id, p.roster_id, p.staff_id, p.assignment_id,
            p.amount_ngn, p.status, p.payment_reference, p.note,
            st.full_name as staff_name, r.name as roster_name, u.name as unit_name,
            at.sign_in_method, at.sign_out_method, at.manual_approved_at
     from payments p
     join staff st on st.id = p.staff_id
     join rosters r on r.id = p.roster_id
     join assignments a on a.id = p.assignment_id
     join slots s on s.id = a.slot_id
     join units u on u.id = s.unit_id
     left join attendance at on at.assignment_id = a.id
     where p.id = $1
     for update of p`,
    [paymentId],
  );
  if (!payment) {
    throw new HttpError(404, "Payment not found.", "PAYMENT_NOT_FOUND");
  }
  return payment;
}

async function notifyAdminsOfQuery(
  client: DbClient,
  payment: PaymentDetail,
  note: string,
  actorStaffId: string,
): Promise<void> {
  const admins = await client.query(
    `select distinct staff_id from (
       select ra.staff_id
       from roster_access ra
       where ra.roster_id = $1
         and ra.role_on_roster = 'roster_admin'
         and ra.status = 'active'
       union
       select hr.staff_id
       from hospital_roles hr
       where hr.hospital_id = $2 and hr.role = 'super_admin'
     ) admins`,
    [payment.roster_id, payment.hospital_id],
  );

  for (const row of admins.rows) {
    const staffId = String(row.staff_id);
    if (staffId === actorStaffId) continue;
    await notify(
      staffId,
      "payment_queried",
      {
        paymentId: payment.id,
        assignmentId: payment.assignment_id,
        rosterId: payment.roster_id,
        staffName: payment.staff_name,
        rosterName: payment.roster_name,
        unitName: payment.unit_name,
        amountNgn: payment.amount_ngn,
        note,
      },
      client,
    );
  }
}

async function transitionPayment(
  client: DbClient,
  staffId: string,
  access: PaymentAccess,
  paymentId: string,
  action: PaymentAction,
  note: string | null,
  paymentReference: string | null,
): Promise<{ id: string; status: string }> {
  const payment = await loadPaymentForUpdate(client, paymentId);
  if (!canAccessPayment(access, payment.hospital_id, payment.roster_id)) {
    throw new HttpError(403, "Payment review access required.", "FORBIDDEN");
  }
  if (
    (action === "mark_paid" || action === "undo_paid") &&
    !access.superAdmin
  ) {
    throw new HttpError(403, "Super admin access required for payments.", "FORBIDDEN");
  }

  const manual = isManualEntry(payment);
  if (
    manual &&
    !payment.manual_approved_at &&
    (action === "confirm" || action === "mark_paid")
  ) {
    throw new HttpError(
      409,
      "Approve the manual attendance entry before confirming this payment.",
      "MANUAL_APPROVAL_REQUIRED",
    );
  }

  let nextStatus: string;
  if (action === "confirm") {
    if (payment.status !== "pending") {
      throw new HttpError(
        409,
        "Only payments needing review can be confirmed.",
        "PAYMENT_STATE",
      );
    }
    nextStatus = "confirmed";
  } else if (action === "mark_paid") {
    if (payment.status !== "confirmed") {
      throw new HttpError(
        409,
        "Only confirmed payments can be marked paid.",
        "PAYMENT_STATE",
      );
    }
    nextStatus = "paid";
  } else if (action === "query") {
    if (payment.status !== "pending" && payment.status !== "confirmed") {
      throw new HttpError(
        409,
        "Only payments needing review or confirmed payments can be queried.",
        "PAYMENT_STATE",
      );
    }
    nextStatus = "disputed";
  } else if (action === "requeue") {
    if (payment.status !== "disputed") {
      throw new HttpError(
        409,
        "Only queried payments can be re-queued.",
        "PAYMENT_STATE",
      );
    }
    nextStatus = "pending";
  } else {
    if (payment.status !== "paid") {
      throw new HttpError(
        409,
        "Only paid payments can be undone.",
        "PAYMENT_STATE",
      );
    }
    nextStatus = "confirmed";
  }
  requireNote(action, note);

  const updated = await queryOne<{ id: string; status: string }>(
    client,
    `update payments p
     set status = $2::payment_status,
         confirmed_by = case
           when $2 = 'confirmed' and p.confirmed_by is null then $3::uuid
           when $2 = 'pending' then null
           when $2 = 'disputed' then null
           else p.confirmed_by
         end,
         confirmed_at = case
           when $2 = 'confirmed' and p.confirmed_at is null then now()
           when $2 in ('pending', 'disputed') then null
           else p.confirmed_at
         end,
         bank_name = coalesce((select bank_name from staff where id = p.staff_id), p.bank_name),
         account_number = coalesce((select account_number from staff where id = p.staff_id), p.account_number),
         account_name = coalesce((select account_name from staff where id = p.staff_id), p.account_name),
         payment_reference = case
           when $6::text = 'undo_paid' then null
           when $2 = 'confirmed' then coalesce($4::text, p.payment_reference)
           when $2 = 'paid' then coalesce($4::text, p.payment_reference)
           when $2 = 'disputed' then p.payment_reference
           when $2 = 'pending' then p.payment_reference
           else null
         end,
         paid_by = case
           when $2 = 'paid' then coalesce(p.paid_by, $3::uuid)
           when $2 in ('pending', 'disputed', 'confirmed') then null
           else p.paid_by
         end,
         paid_at = case
           when $2 = 'paid' and p.paid_at is null then now()
           when $2 in ('pending', 'disputed', 'confirmed') then null
           else p.paid_at
         end,
         note = case
           when $5::text is not null then $5::text
           else p.note
         end
     where p.id = $1
     returning id, status`,
    [paymentId, nextStatus, staffId, paymentReference, note, action],
  );
  if (!updated) {
    throw new HttpError(500, "Could not update the payment.", "UPDATE_FAILED");
  }

  await audit(
    {
      hospitalId: payment.hospital_id,
      actorStaffId: staffId,
      action: `payment.${action}`,
      entity: "payment",
      entityId: paymentId,
      details: {
        from: payment.status,
        to: nextStatus,
        note,
        paymentReference,
        manualEntry: manual,
        manualApprovedAt: toIso(payment.manual_approved_at),
      },
    },
    client,
  );

  if (action === "query" && note) {
    await notifyAdminsOfQuery(client, payment, note, staffId);
  }

  return updated;
}

export async function updatePayment(
  req: Request,
  paymentId: string,
): Promise<Response> {
  if (!uuid.safeParse(paymentId).success) {
    throw new HttpError(404, "Payment not found.", "PAYMENT_NOT_FOUND");
  }
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(updateSchema, await readJson(req));
  const note = normalizedNote(body.note);
  const paymentReference = normalizedNote(body.paymentReference);
  const access = await requirePaymentAccess(staff.id);

  const updated = await tx((client) =>
    transitionPayment(
      client,
      staff.id,
      access,
      paymentId,
      body.action,
      note,
      paymentReference,
    ),
  );
  return json({ payment: updated });
}

export async function bulkUpdatePayments(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(bulkSchema, await readJson(req));
  const note = normalizedNote(body.note);
  const access = await requirePaymentAccess(staff.id);

  const payments = await tx(async (client) => {
    const updated: { id: string; status: string }[] = [];
    for (const id of body.ids) {
      updated.push(
        await transitionPayment(
          client,
          staff.id,
          access,
          id,
          body.action,
          note,
          null,
        ),
      );
    }
    return updated;
  });
  return json({ payments });
}
