# Locum Sync — Implementation Plan

## 0. What this replaces

Today: a Google Sheet with every day of the month, marked with which days need locum cover. Hospital staff manually track who picked what, and payment reconciliation happens by memory and screenshots at month-end.

This spec replaces that sheet with a system that has **memory, identity, and proof of attendance** built in — while starting scoped to One Health Medical Centre, built so a second hospital can be switched on later without a rebuild.

---

## 1. Roles

| Role | Who | Can do |
|---|---|---|
| **Doctor / Staff** | Independent locum doctors, nurses, lab scientists, pharmacists, radiographers, and specialist doctors (pediatricians, cardiologists, etc.) | Register once, join a hospital via invite link, land in the roster matching their profession/specialty, browse and pick slots on that roster only, sync sign-in/out, see their own payment history |
| **Roster Admin** | Whoever runs day-to-day cover for one profession — e.g. the nursing superintendent, the pharmacy lead, the head of pediatrics | Create slots, control visibility, and manage the staff pool for **their own roster only** |
| **Hospital Super Admin** | Hospital-wide ops/management | Everything a Roster Admin can do, on **every roster** at the hospital; creates new rosters; appoints/removes Roster Admins |
| **Finance** | Hospital finance officer | See who actually showed up across every roster, their bank details, amount owed, and export a month-end payment batch |
| **(Future) Platform Super Admin** | Anthropic-of-the-platform, i.e. you | Onboards new hospitals, sets platform-level rules |

A single person can hold Hospital Super Admin + Finance in v1 — but the views stay **logically separate** from day one.

---

## 2. The core idea, end to end

1. **Hospital gets a unique invite link** (`locum.app/join/onehealth-x7q2`).
2. Doctor/staff member opens it, picks (or is told) **which roster** they belong to — Medical Officers, Nursing, Lab, Pharmacy, Radiography, Pediatrics, Cardiology, etc.
   - Already on the platform → sees "One Health Medical Centre — join as [profession]" → **Accept**.
   - Not on the platform → signs up (name, phone, email, profession/specialty, license number, bank details) → account created → linked to that specific roster's pending access list.
3. Staff member now sits in that **roster's pool** with status `pending` until the Roster Admin (or Super Admin) flips them to `active`.
4. Roster Admin creates slots for the month on their roster's own grid (mirrors the old Google Sheet, but per-profession and structured).
5. Roster Admin grants specific active staff visibility into specific slots (or groups of slots) — scoped to that roster.
6. Staff member opens the app, sees only their roster's slots they've been given access to, picks the ones they want.
7. On the shift day, staff member and the front-desk device sync twice — once at arrival, once at departure. This produces an **attendance record** with timestamps, tagged with which roster the shift belongs to.
8. At sign-out, the shift is marked `completed` and queued for **finance** — finance sees all rosters together, since payment doesn't care which profession did the work.
9. Finance sees a running month-end list across every roster: name, account number, shift(s) worked, amount owed, and attendance proof.

---

## 3. Data model

```
Hospital
 ├─ id, name, invite_slug, invite_link_active (bool)
 └─ created_at

Roster                          (NEW — one per profession/specialty at a hospital)
 ├─ id, hospital_id, name (e.g. "Medical Officers", "Nursing", "Pediatrics", "Lab")
 ├─ invite_slug                 (roster-specific join link, nested under the hospital's)
 └─ created_at

Staff                           (renamed conceptually from "Doctor" — covers every profession)
 ├─ id, name, phone, email, profession, specialty, license_number
 ├─ bank_name, account_number, account_name
 ├─ auth (password/OTP), device_id(s) for their phone
 └─ created_at

RosterAccess                    (the "pool" + gatekeeping table — was HospitalDoctorAccess)
 ├─ roster_id, staff_id
 ├─ role_on_roster: member | roster_admin
 ├─ status: pending | active | suspended | removed
 ├─ invited_at, responded_at, updated_by

HospitalSuperAdmin               (NEW — cross-roster access)
 ├─ hospital_id, staff_id_or_user_id

ShiftType                        (roster-scoped, not hospital-scoped)
 ├─ id, roster_id, name (e.g. "OPD Night", "Night Duty", "Weekend Cover")
 ├─ default_rate, default_start_time, default_end_time

LocumSlot                        (one row = one unit/day/shift needing cover — the sheet's "row")
 ├─ id, roster_id, unit (column, e.g. "IPD", "Ward 4", "Dispensary"), shift_type_id, date, start_time, end_time
 ├─ rate (copied from shift_type at creation, editable per slot)
 ├─ capacity, status: open | partially_filled | filled | cancelled
 ├─ created_by

SlotVisibility                   (who can even see this slot)
 ├─ slot_id, staff_id  (OR slot_id, applies_to = "all_active" for broadcast slots)

ShiftAssignment                  (a staff member claiming a slot)
 ├─ id, slot_id, staff_id
 ├─ picked_at
 ├─ status: booked | checked_in | completed | no_show | cancelled

AttendanceRecord
 ├─ id, assignment_id
 ├─ sign_in_time, sign_in_method, sign_in_device_id
 ├─ sign_out_time, sign_out_method, sign_out_device_id
 ├─ flagged (bool)

PaymentRecord
 ├─ id, assignment_id, staff_id, hospital_id, roster_id
 ├─ amount, status: pending | confirmed | paid
 ├─ confirmed_by, paid_at, payment_reference
```

**What changed and why:** everything that used to hang off `Hospital` directly (staff pool, units, slots) now hangs off `Roster` instead. A hospital is just a container for rosters; a roster is where all the actual scheduling happens. `HospitalSuperAdmin` is the new cross-cutting role that can reach into every roster without needing separate membership in each one. Finance and `PaymentRecord` stay hospital-wide, since payment doesn't care which roster a shift came from.

---

## 4. The invite link, in detail

- The hospital's base invite link resolves to a **"which team are you joining?"** picker listing its rosters (Medical Officers, Nursing, Lab, Pharmacy, Radiography, Pediatrics, Cardiology...), or a Roster Admin can share a **roster-specific link** that skips the picker entirely (useful for "send this straight to the pharmacy WhatsApp group").
  - **Logged-in staff** → picks/lands on a roster → "Request to join [Roster name]" → creates a `RosterAccess` row at `pending` → that roster's admin reviews and activates.
  - **New visitor** → picks a roster → short signup form (now including profession/specialty) → account created → same `pending` row created automatically.
- Each Roster Admin sees a **"Join Requests"** queue scoped to their own roster only. The Hospital Super Admin sees every roster's queue.
- Either the hospital-level link or an individual roster's link can be deactivated/regenerated independently.

---

## 5. Admin: slot creation and access control

**Creating slots** — this is the digitized Google Sheet, per roster:
- A Roster Admin picks a month, sees their roster's own calendar grid with their roster's own units as columns (a nurse's units are wards/shifts, not OPD1/OPD2).
- For any day, add one or more `LocumSlot`s. Bulk mode for recurring gaps still applies.
- A Hospital Super Admin can switch between rosters from one account rather than needing a separate login per roster.

**Controlling who sees what** — unchanged in mechanism, now just scoped per roster:
- **Broadcast** to all `active` staff on that roster, or **Targeted** to a hand-picked list within that roster.
- Suspending someone from a roster only affects that roster — a nurse suspended from Ward 4 nursing isn't touched if she's separately part of another roster she qualifies for.
- Live fill-status view, same as before, per roster.

---

## 6. Sign-in / sign-out sync

You flagged the real tension: a plain PIN can be photographed and handed to a colleague; GPS geofencing is heavier engineering than this needs right now. The middle path:

**v1 mechanism: rotating QR code, displayed on the desk device, scanned by the doctor's authenticated phone.**

- The front-desk device (tablet/computer, logged into a fixed "Front Desk" account) shows a QR code that **regenerates every 20–30 seconds**.
- The doctor opens the Locum app on *their own logged-in phone* and scans it.
- Because the code expires quickly, it can't be screenshotted in advance and used later, and it can't be scanned remotely — the doctor's phone has to be physically in front of the device.
- The scan is tied to the doctor's authenticated session, not just "whoever has the code" — so the meaningful proxy question becomes "did the doctor hand *their own logged-in phone* to someone else," which is a much smaller and more socially-costly ask than sharing a 4-digit PIN over WhatsApp.
- First scan of the day for that assignment = sign-in. Next scan = sign-out. The device shows a friendly confirmation ("Dr. Adeyemi signed in, 8:02am") so front desk staff has a visual double-check too.

**Anti-proxy hardening (v1.1, cheap to add later, not blocking launch):**
- Require the doctor to also tap a "Confirm it's you" button in-app right after scanning (adds a deliberate second action, harder to do passively for someone else).
- Optional selfie capture on sign-in only, stored against the attendance record — not for facial-recognition matching in v1, just a visual audit trail finance/admin can glance at if a shift is disputed.
- Log the device_id of the phone that scanned — repeated sign-ins from the same phone under different doctor names is an easy fraud flag.

**Fallback:** if the QR device camera fails or a doctor's phone camera fails, the front desk can manually mark sign-in/out from the desk screen; admins can also help correct times from the admin attendance panel. Every manual entry is tagged `flagged = true` and shows the desk device name or "entered manually by [admin name]", so it's visible, not silent, at month-end.

---

## 7. Finance view

- Table, filterable by month: **Doctor name · Account details · Shift(s) worked · Sign-in/out times · Amount · Status**.
- Amount comes straight from the slot's `rate` (fixed per shift type at creation — no ad hoc negotiation, per your call).
- "Status" moves: `pending` (shift completed, not yet reviewed) → `confirmed` (finance has checked attendance is clean) → `paid` (marked after the actual bank transfer, reference number optional).
- Flagged attendance records (manual entries, no sign-out captured, etc.) are visually called out so finance investigates before paying, rather than auto-approving.
- Month-end export (CSV to start) — a doctor's bank details only need to be entered once on their profile, not re-typed per payment.

---

## 8. Staff member's own view

- **Profile**: name, profession/specialty, license number, bank details, phone/email — one-time setup, editable anytime.
- **Rosters**: list of hospital rosters they're linked to (a staff member could plausibly belong to more than one roster if they're credentialed for both, e.g. a doctor covering both Pediatrics and Medical Officer slots) — each showing access status.
- **Available slots**: shown per roster, only slots they've been granted visibility into, grouped by date; tap to claim.
- **My shifts**: upcoming (booked), today's (with the "sync now" scan button when in range), and history (completed, with what was paid) — pooled across all their rosters in one list, since that's how their week actually looks.
- **Payment history**: simple list — date, hospital, roster, amount, status.

---

## 9. Build phases

**Phase 1 — Replace the sheet (core loop, single roster)**
Hospital invite link → doctor signup/join → admin creates & targets slots → doctor picks → QR sign-in/out → finance table. This alone kills the spreadsheet, scoped to Medical Officers first.

**Phase 2 — Trust & polish**
"Confirm it's you" tap, selfie-on-sign-in, saved doctor groups for targeting, flagged-record review UI, CSV export formatting finance actually wants.

**Phase 3 — Multi-roster**
Introduce `Roster` as its own entity; roster-specific invite links and join pickers; Roster Admin vs. Hospital Super Admin permissions; each new profession (Nursing, Lab, Pharmacy, Radiography, Pediatrics, Cardiology...) stood up as its own roster with its own units. Finance view already spans rosters with no changes needed, since `PaymentRecord` was hospital-scoped from the start.

**Phase 4 — Multi-hospital**
Turn `Hospital` from a single fixed row into a real tenant switcher; platform-level super-admin onboarding flow; per-hospital branding on the invite landing page.

---

## 10. Business rules (decided)

- **No-shows**: slots do **not** auto-reopen. If a doctor books a slot and never signs in, it stays `booked`/marked no-show and admin manually releases it back to `open`. Keeps a human in the loop for a situation that usually needs a phone call anyway.
- **Editing a booked slot**: if admin changes the time or rate on a slot after a doctor has already claimed it, the assignment drops to a `pending_reconfirmation` state. The doctor is notified in-app and must re-confirm before the assignment counts as `booked` again. If they decline, the slot reopens (per the no-shows rule above, admin still has to actively release it if the doctor simply doesn't respond).
- **Same-day multiple shifts**: a doctor *can* hold two assignments on the same day, but the app enforces **no time overlap** at booking time — a slot that conflicts with a shift they already hold is shown as unavailable to them (not just discouraged, actually blocked).
- **QR scan disambiguation**: when a doctor has more than one active assignment on the day they're scanning, the app shows a quick pick-list ("Which shift is this?") right after the scan, before recording sign-in/out. With only one active assignment that day (the common case), this step is skipped entirely and the scan records straight through.
