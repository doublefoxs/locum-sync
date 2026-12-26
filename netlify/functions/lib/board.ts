import { many } from "./db.js";
import { overlaps } from "./time.js";

type SlotRow = {
  id: string;
  unit_id: string;
  slot_date: string;
  start_at: string | Date;
  end_at: string | Date;
  pay_ngn: number;
  capacity: number;
  visibility: "broadcast" | "targeted";
  is_draft: boolean;
  version: number;
  cancelled_at: string | null;
  taken: number | string;
  targeted_to_me?: boolean;
};

type UnitRow = {
  id: string;
  name: string;
  duration_label: string;
  default_start: string;
  default_duration_minutes: number;
  default_pay_ngn: number;
  position: number;
};

type AssignmentRow = {
  id: string;
  slot_id: string;
  status: string;
  start_at: string | Date;
  end_at: string | Date;
};

type ClaimantRow = {
  id: string;
  slot_id: string;
  staff_id: string;
  status: string;
  full_name: string;
  is_placeholder: boolean;
  invite_pending: boolean;
  email: string | null;
  phone: string | null;
  profession_code: string | null;
  profession_other: string | null;
};

type TargetRow = {
  slot_id: string;
  staff_id: string;
  full_name: string;
};

export type BoardSlot = {
  id: string;
  unitId: string;
  slotDate: string;
  startAt: string;
  endAt: string;
  payNgn: number;
  capacity: number;
  visibility: "broadcast" | "targeted";
  isDraft: boolean;
  version: number;
  taken: number;
  targetedToMe: boolean;
  myAssignmentId: string | null;
  myStatus: string | null;
  overlapsMine: boolean;
  claimants?: {
    id: string;
    staffId: string;
    status: string;
    fullName: string;
    isPlaceholder?: boolean;
    invitePending?: boolean;
    email?: string | null;
    phone?: string | null;
    professionCode?: string | null;
    professionOther?: string | null;
  }[];
  targetStaffIds?: string[];
  targetNames?: string[];
};

export type BoardUnit = {
  id: string;
  name: string;
  durationLabel: string;
  defaultStart: string;
  defaultDurationMinutes: number;
  defaultPayNgn: number;
  position: number;
};

export type BoardResponse = {
  roster: {
    id: string;
    name: string;
    slug: string;
    hospitalId: string;
    hospitalName: string;
    timezone: string;
  };
  units: BoardUnit[];
  slots: BoardSlot[];
  from: string;
  to: string;
  canManage: boolean;
  me: { staffId: string };
};

export async function loadBoard(input: {
  staffId: string;
  rosterId: string;
  from: string;
  to: string;
  admin: boolean;
  roster: {
    id: string;
    name: string;
    slug: string;
    hospital_id: string;
    hospital_name: string;
    timezone: string;
  };
}): Promise<BoardResponse> {
  const { staffId, rosterId, from, to, admin, roster } = input;

  const units = await many<UnitRow>(
    `select id, name, duration_label, default_start,
            default_duration_minutes, default_pay_ngn, position
     from units
     where roster_id = $1 and archived_at is null
     order by position, name`,
    [rosterId],
  );

  const visibilityFilter = admin
    ? ""
    : `and s.is_draft = false
       and (
         s.visibility = 'broadcast'
         or exists (
           select 1 from slot_targets t
           where t.slot_id = s.id and t.staff_id = $4
         )
       )`;

  const slotParams: unknown[] = admin
    ? [rosterId, from, to]
    : [rosterId, from, to, staffId];

  const slots = await many<SlotRow>(
    `select s.id, s.unit_id, s.slot_date::text as slot_date,
            s.start_at, s.end_at, s.pay_ngn,
            s.capacity, s.visibility, s.is_draft, s.version, s.cancelled_at,
            coalesce(sf.taken, 0)::int as taken,
            ${
              admin
                ? "false"
                : `exists (
                     select 1 from slot_targets t
                     where t.slot_id = s.id and t.staff_id = $4
                   )`
            } as targeted_to_me
     from slots s
     left join slot_fill sf on sf.slot_id = s.id
     where s.roster_id = $1
       and s.slot_date between $2::date and $3::date
       and s.cancelled_at is null
       ${visibilityFilter}
     order by s.slot_date, s.start_at, s.id`,
    slotParams,
  );

  const slotIds = slots.map((slot) => slot.id);

  let myAssignments: AssignmentRow[] = [];
  if (!admin && slotIds.length > 0) {
    myAssignments = await many<AssignmentRow>(
      `select a.id, a.slot_id, a.status, s.start_at, s.end_at
       from assignments a
       join slots s on s.id = a.slot_id
       where a.staff_id = $1
         and a.status in ('booked','pending_reconfirmation','checked_in')
         and s.slot_date between ($2::date - interval '2 days')
                             and ($3::date + interval '2 days')`,
      [staffId, from, to],
    );
  }

  let claimants: ClaimantRow[] = [];
  let targets: TargetRow[] = [];
  if (slotIds.length > 0) {
    claimants = await many<ClaimantRow>(
      `select a.id, a.slot_id, a.staff_id, a.status, st.full_name,
              st.is_placeholder,
              (st.invite_token is not null and st.invite_accepted_at is null) as invite_pending,
              st.email, st.phone, st.profession_code, st.profession_other
       from assignments a
       join staff st on st.id = a.staff_id
       where a.slot_id = any($1::uuid[])
         and a.status in ('booked','pending_reconfirmation','checked_in','completed','no_show')
       order by a.claimed_at`,
      [slotIds],
    );
  }
  if (admin && slotIds.length > 0) {
    targets = await many<TargetRow>(
      `select t.slot_id, t.staff_id, st.full_name
       from slot_targets t
       join staff st on st.id = t.staff_id
       where t.slot_id = any($1::uuid[])
       order by st.full_name`,
      [slotIds],
    );
  }

  const myBySlot = new Map(myAssignments.map((a) => [a.slot_id, a]));
  const claimantsBySlot = new Map<string, ClaimantRow[]>();
  for (const row of claimants) {
    const list = claimantsBySlot.get(row.slot_id) ?? [];
    list.push(row);
    claimantsBySlot.set(row.slot_id, list);
  }
  const targetsBySlot = new Map<string, TargetRow[]>();
  for (const row of targets) {
    const list = targetsBySlot.get(row.slot_id) ?? [];
    list.push(row);
    targetsBySlot.set(row.slot_id, list);
  }

  const boardSlots: BoardSlot[] = slots.map((slot) => {
    const mine = myBySlot.get(slot.id);
    const overlapsMine =
      !admin &&
      !mine &&
      myAssignments.some((assignment) =>
        overlaps(slot.start_at, slot.end_at, assignment.start_at, assignment.end_at),
      );

    const slotClaimants = claimantsBySlot.get(slot.id) ?? [];
    const slotTargets = targetsBySlot.get(slot.id) ?? [];

    return {
      id: slot.id,
      unitId: slot.unit_id,
      slotDate: slot.slot_date,
      startAt: new Date(slot.start_at).toISOString(),
      endAt: new Date(slot.end_at).toISOString(),
      payNgn: slot.pay_ngn,
      capacity: slot.capacity,
      visibility: slot.visibility,
      isDraft: Boolean(slot.is_draft),
      version: slot.version,
      taken: Number(slot.taken ?? 0),
      targetedToMe: Boolean(slot.targeted_to_me),
      myAssignmentId: mine?.id ?? null,
      myStatus: mine?.status ?? null,
      overlapsMine,
      claimants: slotClaimants.map((row) => ({
        id: row.id,
        staffId: row.staff_id,
        status: row.status,
        // Always send the full name. The board decides what to show: admins
        // see it whole, staff see the doctor's first name (see shortName()).
        // Truncating here made every "Dr. Amina Yusuf" collapse to "Dr.".
        fullName: row.full_name,
        isPlaceholder: Boolean(row.is_placeholder),
        invitePending: Boolean(row.invite_pending),
        ...(admin
          ? {
              email: row.email,
              phone: row.phone,
              professionCode: row.profession_code,
              professionOther: row.profession_other,
            }
          : {}),
      })),
      ...(admin
        ? {
            targetStaffIds: slotTargets.map((row) => row.staff_id),
            targetNames: slotTargets.map((row) => row.full_name),
          }
        : {}),
    };
  });

  return {
    roster: {
      id: roster.id,
      name: roster.name,
      slug: roster.slug,
      hospitalId: roster.hospital_id,
      hospitalName: roster.hospital_name,
      timezone: roster.timezone,
    },
    units: units.map((unit) => ({
      id: unit.id,
      name: unit.name,
      durationLabel: unit.duration_label,
      defaultStart: String(unit.default_start).slice(0, 5),
      defaultDurationMinutes: unit.default_duration_minutes,
      defaultPayNgn: unit.default_pay_ngn,
      position: unit.position,
    })),
    slots: boardSlots,
    from,
    to,
    canManage: admin,
    me: { staffId },
  };
}
