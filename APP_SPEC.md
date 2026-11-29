# Locum Sync — Complete Application Specification

> Canonical description of the app. Where `implementation.md` (an earlier planning draft) disagrees with this file, **this file wins**. The React files in `mockups/` show the intended look and interactions; `schema.sql` is the database.

---

## 1. What this is and why

**Locum Sync** lets a hospital fill gaps in its duty rota with pre-approved, external locum staff, and proves afterwards that the locum actually turned up so finance can pay with confidence.

**Context:** One Health Medical Centre (Nigeria). Today the process is a Google Sheet: one row per day of the month, one column per unit, and the word **"Locum"** typed in red wherever cover is needed. A locum "picks" a shift by replacing the red word with their own name (also in red). Regular staff names appear in black. Finance reconciles month-end from memory and the sheet.

**What the sheet does that must be preserved**
- Whole-month, whole-unit overview in one screen.
- Red "Locum" = needs cover. A red name = a locum took it. Black names = regular staff.
- Column headers carry the location *and* the duration: `IPD`, `FLOATING`, `OPD 1` and `ER` are 24-hour; `OPD 2 (9-5)`; `OPD 3 (10 to 7)`.
- Some cells need two people (e.g. `Locum/Dr Nnamdi Samuel`, `Mohammed/Kachi`) — one seat taken, one still open.
- Admin sets it up in seconds by typing; locums see the whole sheet but can only act on the "Locum" cells.

**What the app adds:** access control (who may see/pick), proof of attendance (sign-in/sign-out at the front desk), a payment-ready record, and the ability to run separate rotas per profession.

**Scale:** about 50–100 users in total. One hospital now (One Health), designed so more hospitals can be added later.

---

## 2. Roles

| Role | Who | Can do |
|---|---|---|
| **Staff (locum)** | Doctors of every specialty, nurses, pharmacists, pharmacy technicians, lab scientists, radiographers, etc. | Register once, join a hospital via invite link, see and claim slots on rosters they have been approved for, sync arrival/departure, see own shifts and payment status |
| **Roster Admin (unit admin)** | Lead for one profession (e.g. nursing superintendent) | Everything about **their roster only**: units, slots, visibility, staff pool, attendance; review completed shifts and confirm/query/re-queue payments. Cannot see bank details, export, mark paid or undo paid. |
| **Hospital Super Admin (main admin)** | Hospital management | All rosters; creates rosters; appoints Roster Admins; manages invite links and front-desk devices; reviews all completed work and owns every payment action, including bank details, export, mark paid and undo paid. |
| **Front-desk device** | A tablet/computer at reception, logged in as a device (not a person) | Displays the rotating QR code and the live arrivals feed |
| *(Future)* Platform admin | Whoever runs the platform | Onboards additional hospitals |

There is no separate finance role or finance user. One person can hold several roles (e.g. Super Admin + Roster Admin) but permissions are checked per role, never assumed.

### Permission matrix

| Action | Staff | Roster Admin | Super Admin |
|---|---|---|---|
| Register / edit own profile | ✔ | ✔ | ✔ |
| See roster board | own approved rosters, locum cells only | own roster, full | all rosters, full |
| Claim slot | ✔ (one at a time; if visible + seat free + no overlap) | — | — |
| Cancel own claimed shift | ✔ (>24h before start) | — | — |
| Create/edit/remove units | — | own roster | all |
| Create/edit slots, seats, pay, time | — | own roster | all |
| Share a slot with one person | — | own roster | all |
| Approve/decline/suspend/remove staff | — | own roster | all |
| Release a no-show slot | — | own roster | all |
| Manual sign-in/out correction | — | own roster | all |
| Front-desk QR sign-in/out + manual entry | — | — | — |
| Create rosters, appoint Roster Admins | — | — | ✔ |
| Review completed work / payment status | own only | own roster | all rosters |
| Confirm / query / re-queue payment | — | own roster | all rosters |
| See bank details | own only | — | all rosters |
| Export / mark paid / undo paid | — | — | ✔ |

---

## 3. Glossary

- **Hospital** — the tenant. Has an invite link.
- **Roster** — a separate board per profession/specialty: *Medical Officers, Pediatrics, Cardiology, Nursing, Pharmacy, Lab, Radiography…* Each roster has its own units, staff pool, slots and (optionally) admin. Every doctor specialty is its **own** roster.
- **Unit** — a column on a roster board: *IPD, Floating, OPD 1, OPD 2, OPD 3, ER* (medical officers); *Ward A, ICU…* (nursing). Has a duration label (24h, 12h, 9am–5pm) and default start/end time and default pay.
- **Slot** — one cell: a unit on a date, with its own start/end time, pay, and number of seats. Only cells that need cover are slots; everything else on the grid is just a blocked cell.
- **Seat (capacity)** — how many people a slot needs. Default 1. Admin can add seats with a "+" on the cell.
- **Claim / Assignment** — a staff member taking one seat of a slot.
- **Visibility** — *broadcast* (all active staff on that roster) or *targeted* (one named person — used for urgent cover).
- **Attendance** — the sign-in and sign-out record for an assignment.
- **Payment record** — the reviewed shift and payout status; Roster Admins confirm the work, Super Admins own payment.

---

## 4. User journeys

### 4.1 Joining a hospital (invite link)
1. Hospital (or a roster admin) shares a link such as `/join/onehealth-x7q2` (hospital-wide) or `/join/onehealth-x7q2/nursing` (roster-specific; skips the "which team?" picker).
2. The page offers two paths:
   - **"I already have a profile"** → confirm identity (login) → one **Accept invite** button. Profile, training details and bank details carry over. No form.
   - **"I'm new here"** → full registration form (§6), including all bank details → account created.
3. If the link was hospital-wide, the person picks the roster that matches their profession (pre-selected from their profession where it maps cleanly).
4. A `pending` access request is created for that roster. The person sees a "waiting for approval" screen.
5. The Roster Admin (or Super Admin) sees it in the roster's **Join requests** queue → **Approve** (becomes `active`) or **Decline**.
6. Links can be switched off or regenerated at any time by an admin.

### 4.2 Roster admin creates the month's cover needs
1. Opens their roster's board: dates down the side, units across the top.
2. **Click** a cell → it becomes a "needs cover" slot and the editor opens. Or **drag across many cells** → bulk-mark them in one go.
3. In the editor per slot: **time & duration**, **pay**, **number of seats**, and **share with one person only** (optional).
4. **"+" on a cell** adds a seat without opening the editor.
5. **Add unit / remove unit** at any time (removal asks for confirmation and states how many open and claimed shifts it will take off the board).
6. **Unit settings** (edit icon on the column header): name, duration label, default start time and **default pay**. The add-unit form asks for the same fields. Changing a unit's default affects only *new* slots, never ones already created.

### 4.3 Staff pick shifts
1. Staff see the **entire roster grid** (same shape as the sheet) but regular-staff cells are plain blocked cells with **no names**. Only needs-cover cells are coloured and clickable.
2. **Click** a cell for details (time, pay, seats open) and **Claim**. Staff claim one shift at a time; drag/bulk claim is not offered and the API rejects multi-slot claims.
3. Cells shared only with them show a ⚡ badge.
4. Cells already full show the first name of the claimant; cells that overlap a shift they already hold are **blocked** (not claimable).
5. **My shifts** tab lists everything they have claimed with date, unit, time, pay, and a running total. A staff member can cancel a claimed shift from here, but only more than 24 hours before it starts; the window is enforced server-side.

### 4.4 Urgent single-person share
Admin opens a slot → "Share urgently with one person only" → picks a name from the active pool. The slot is invisible to everyone else (they see a plain blocked cell) and appears with ⚡ for the chosen person, who is notified. Admin can later widen it back to the whole pool.

### 4.5 On the day: arrival and departure
1. The **front-desk device** shows a QR code that changes every ~20 seconds.
2. Staff open **Sync attendance** in the app → **Scan to sign in** → camera reads the code.
3. The server verifies the code is fresh and the person has a claimed shift today; records `sign_in_at`.
4. The desk screen shows a live confirmation (name, unit, time, "late" if applicable); the phone shows "Signed in at 8:02am".
5. At the end of the shift, same flow → **Scan to sign out**.
6. If the person has **more than one** active shift that day, the app shows a pick-list ("Which shift is this?") before recording. With one shift this step is skipped.
7. On sign-out the assignment becomes `completed` and a payment record appears for finance as `pending`.

### 4.6 Slot changes after someone has claimed
If an admin changes **time or pay** on a slot that already has claimants, each claimant's assignment goes to `pending_reconfirmation`, they are notified, and must reconfirm. If they decline (or admin chooses to release), the seat reopens. A seat in `pending_reconfirmation` still counts as taken until released.

### 4.7 No-shows
Nothing reopens automatically. The attendance view flags an overdue arrival; the admin phones the person and, if needed, **manually releases** the seat back to open.

### 4.8 Month-end payments
The **Payments** screen is part of the admin app, not a separate finance area. It defaults to the current calendar month and can switch to Last 7 days, Last 1 month or a custom inclusive date range. A Roster Admin sees completed shifts for their roster; a Super Admin sees all rosters and owns bank details and payout actions.
 Statuses are **Needs review** (`pending`), **Confirmed**, **Queried** (`disputed`) and **Paid**. Manual entries cannot be confirmed or paid until a roster admin/super admin approves the attendance entry. Roster Admins can confirm, query with a note and re-queue queried rows. Super Admins can do those actions plus mark confirmed rows paid in one click, undo a paid status with a note, and export confirmed unpaid rows as CSV; after export, they are offered a bulk action to mark those exported rows paid. Bank details and payment references are server-redacted for Roster Admins. Every transition writes an audit record with actor, old status, new status and note; querying a payment notifies roster admins/super admins.

---

## 5. Screens

### 5.1 Join gate and registration (`mockups/LocumSyncApp.jsx` → *JoinGate*, *Onboarding*)
Toggle "I'm new here / I already have a profile". Returning flow lists the person's existing profile and offers **Accept invite**. New flow is the form in §6.

### 5.2 Staff app
Header with name, profession, roster badge. Tabs:
- **Roster** — the grid (§5.4, staff mode).
- **My shifts** — claimed shifts, per-shift pay, total.
- **Sync attendance** — shows the shift to sync, state (not signed in / signed in / complete), scan button.
- Waiting-for-approval screen when access is `pending`.

### 5.3 Admin app
- **Roster switcher** chips across the top (with pending-request counts). Super Admin sees all; Roster Admin sees theirs. **New roster** button (Super Admin).
- Tabs: **Roster board**, **Staff pool** (join requests, active pool, suspend/reactivate), **Attendance**, **Payments**.

### 5.4 The roster grid (core component, shared by staff and admin)
- Rows = dates; columns = units, each header showing name + duration label; sticky date column; horizontally scrollable on small screens.
- **Cell states**
  - *Blocked/regular* — grey. Admin sees initials of the rostered person; staff see nothing.
  - *Needs cover* — amber. Label "Needs cover"; with multiple seats "Needs cover (1/2)".
   - *Filled* — green. Shows the first name of the person who took the seat, with "+ n" for extra seats; for the viewer's own claim: blue "You" or "You + n more".

  - *Targeted* — ⚡ badge (admin: sees who it is shared with; the chosen staff: sees ⚡; everyone else: plain blocked).
- **Interaction** — admins can mouse-down/drag across eligible cells and confirm bulk actions in a floating bar. Staff always claim one shift at a time: a single click opens the detail modal; drag/selection and bulk claim are unavailable. (Touch: admin long-press then drag.)
- **Admin-only** — trash icon on each column header (remove unit with confirmation); edit icon for unit settings (default time and pay); "+ Add unit" (including its default pay); "+" seat button on each slot.
- Legend under the grid.

### 5.5 Attendance (admin)
Date range selector (current month by default; Last 7 days, Last 1 month and Custom). One row per claimed seat in that range: date, staff, unit, scheduled time, **status pill**, signed-in time, signed-out time. Recomputes every ~15 seconds and instantly on a new scan. Statuses in §7.

### 5.6 Front-desk device
Full-screen: hospital name, QR code with countdown bar ("refreshes in 14s"), today's activity feed (sign-ins/outs with unit, time and a "late" tag), and a **manual entry** link for when the device or a phone camera fails.

### 5.7 Payments (admin)
Date range selector (current month by default; Last 7 days, Last 1 month and Custom); summary tiles (Needs review / Confirmed / Queried / Paid); status tabs, staff search and unit filter; rows grouped by staff with subtotals. Each completed shift shows the profession label (never a raw slug), plain status labels, attendance evidence, manual-entry approval state, query/paid notes and actor metadata. Below ~700px the table switches to an equivalent card layout; loading, error, empty-range and no-match states are explicit.
 Roster Admin actions: **1 · Confirm** (optional note), Query (required note), Re-queue. Super Admin additionally sees bank details, **2 · Mark paid** (one click), Undo paid (required note) and **Export confirmed (n)**, which downloads only confirmed unpaid rows and then offers a bulk mark-paid confirmation. Confirm and Mark paid are styled as one two-step sequence; the next available action is primary and unavailable actions are disabled with a tooltip explaining why. Manual entries awaiting approval and queried rows are shown in red. Money columns are right-aligned with tabular figures.

---

## 6. Registration form (all fields)

**Basic details** — Full name · Email · Phone · **Profession** (drives roster routing and which regulatory body is asked about) · "Please specify" if Other.

Professions and regulatory bodies:

| Profession | Regulator |
|---|---|
| Medical Officer, Pediatrician, Cardiologist, OBGYN, Surgeon and other doctor specialties | MDCN |
| Nurse / Midwife | NMCN |
| Medical Lab Scientist | MLSCN |
| Pharmacist, Pharmacy Technician | PCN |
| Radiographer | RRBN |
| Other | free text |

**Training background**
- School attended
- Year of graduation
- Year finished **housejob / internship** (doctors do *housejob*; nurses, pharmacists, pharmacy technicians and lab scientists do *internship* — one field, labelled "housejob/internship")
- Where they did it
- **Have you done NYSC?** Yes/No. If Yes → year finished and where they served. If No → a note that some slots may be limited to fully-served staff.

**Current practice** — Are you currently working somewhere? Yes/No → if Yes, where. (If No, they are noted as available.)

**Registration & license** — Full registration with their regulator? Yes/No. If Yes → license number and "valid through" year. *(Open item: if a person can hold full registration with a lapsed license, split into two independent Yes/No questions.)*

**Payment details** — Bank name · Account number · Account name. All three are mandatory on new registration, validated client- and server-side; they can be completed later on the profile page. Visible only to the staff member and Super Admin.

Rules: name, profession and all bank details are mandatory on registration; everything else can be completed later but admins can see completeness when approving. Profile data is entered **once** and reused across hospitals.

---

## 7. Attendance state machine

Per assignment, evaluated against the slot's scheduled start (default **grace = 15 minutes**, configurable per hospital):

| State | Meaning |
|---|---|
| **Upcoming** | Before scheduled start |
| **Grace period** | Start time passed, within grace, not yet signed in |
| **Not arrived · overdue** | Past grace, no sign-in |
| **On duty · on time** | Signed in within grace, not signed out |
| **On duty · arrived late** | Signed in after grace, not signed out |
| **Shift complete** | Signed out → payment record created (`pending`) |
| **No-show** | Admin marks/releases after overdue (manual) |

Late arrival is a **flag for admin/finance**, not an automatic pay deduction (policy decision for the hospital; see §14).

Overnight shifts (e.g. 8pm–8am) cross midnight: store `start_at`/`end_at` as timestamps; a shift belongs to the date it starts on.

---

## 8. Sign-in / sign-out mechanism and fraud resistance

### Mechanism (v1)
- The front-desk device is registered as a **desk device** with its own secret. It requests a short-lived token (~20 s) from the server and renders it as a QR code. Tokens are HMAC-signed and contain device id + issue time; the server accepts the current and previous window only.
- The staff member's phone, **logged in as that person**, scans the QR and posts `{token, assignmentId?}` to the server.
- The server checks: token fresh and genuine → user has an eligible claimed assignment whose window includes now (allow early arrival, e.g. 60 min before start) → not already signed in (for sign-in) / signed in (for sign-out) → writes the attendance row and pushes an event to the desk feed.
- Scan #1 for an assignment = sign-in; scan #2 = sign-out.

### Why the code is not per-slot
The rotating code proves *a real phone was physically at the desk just now* (defeats screenshots and remote use). **Which shift** comes from the person's authenticated session and their claimed assignments (with the pick-list when there are several).

### The proxy problem (someone else signs in using the doctor's login)
Layered, in order of effort:
1. **Device binding & logging** — record a device id for each scan; alert admin when one phone signs in under different people, or a person's phone changes often. *(Cheap; v1.)*
2. **"Confirm it's you" tap** after the scan. *(Cheap; v1.1.)*
3. **Selfie at sign-in** stored on the attendance record as an audit trail (no face matching). *(Medium; v1.1 — recommended.)*
4. **In-app biometric/PIN re-auth** (device Face ID / fingerprint) before scanning. *(Medium.)*
5. **Face match** against profile photo. *(Heavy; privacy/regulatory review first — not planned.)*

### Fallback
If the desk device camera fails: the front desk enters sign-in/out manually with a reason. Admins may also help correct times. Every manual entry is tagged `flagged`, shows the desk device or admin who entered it, the reason, and an approval state. Roster admins/super admins approve it before finance can confirm or pay; editing a manual entry clears approval and resets a confirmed payment to Needs review.

---

## 9. Business rules (decided)

1. **Pay is set by the admin, in the app — never hard-coded.** Each unit has a **default pay** (edited in unit settings); a new slot copies it, and the admin can override it per slot. Staff cannot negotiate. A slot whose pay is not set (0) is **not claimable** until the admin sets it.
2. **Seats**: a slot may need more than one person; each claim takes one seat; "partially filled" is a normal state.
3. **No overlaps**: a person cannot claim a slot that overlaps any shift they already hold (across all rosters). Enforced at the database level.
4. **Same-day double shifts** are allowed if they don't overlap; attendance scans then show a pick-list.
5. **Edits after claim** (time or pay) force reconfirmation (§4.6).
6. **No-shows** are released manually by admin; nothing reopens automatically.
7. **Suspending** someone hides all *unclaimed* slots from them on that roster; shifts already claimed/completed are untouched so payment integrity is preserved.
8. **Removing a unit** warns with counts of open and claimed shifts; history for completed shifts is kept for finance (soft delete).
9. **Visibility** is broadcast-to-roster or targeted to one person; targeted slots are invisible to everyone else.
10. **A staff member can belong to more than one roster** (e.g. a doctor credentialed for both Medical Officers and Pediatrics); My shifts pools across rosters.
11. **Staff never see regular-staff names** on the grid.
12. **Finance spans all rosters**; admins never see bank details.
13. **Every action that changes slots, access, attendance or payment is audit-logged** (who, what, when, old/new status and note where relevant).
14. **Manual attendance must be approved** by a roster admin/super admin before a payment can be confirmed or marked paid.
15. **Money is admin-defined only**; no automatic deductions for lateness or early sign-out.

---

## 10. Data model (summary — full DDL in `schema.sql`)

```
hospitals ──< rosters ──< units
                │   └────< slots ──< slot_targets
                │            └────< assignments ──1 attendance
                │                         └──────1 payments
staff ──< roster_access >── rosters        (status: pending | active | suspended | removed | declined)
staff ──< hospital_roles >── hospitals     (super_admin | finance)
hospitals ──< desk_devices
staff ──< notifications          audit_log (everything)
```

Key points: `roster_access.role_on_roster` is `member` or `roster_admin`; `slots` hold date, `start_at`, `end_at`, `pay_ngn`, `capacity`, `visibility`; `assignments` carry a time range with a **database exclusion constraint** that prevents overlapping active assignments per person; `attendance` holds sign-in/out times, method, device, flags, `manual_reason`, `manual_approved_by` and `manual_approved_at`; `payments` snapshot the amount and bank details at confirmation time and store `confirmed_by`, `paid_by`, `paid_at`, reference and query/undo notes. Full DDL is in `schema.sql` plus `db/migrations/*.sql`; migrations are never applied by editing `schema.sql`.

---

## 11. API surface (suggested; all server-side, authenticated, role-checked)

**Auth/profile** — `GET /me` · `PUT /me/profile` · `GET /invite/:slug` (public: hospital + roster info) · `POST /invite/:slug/join`

**Roster admin** — `GET /rosters` · `POST /rosters` (super) · `GET /rosters/:id/board?from=&to=` · `POST/PATCH/DELETE /rosters/:id/units` · `PUT /slots/:id` (create/update: time, pay, capacity, visibility, target) · `POST /slots/bulk` (mark many cells) · `POST /slots/:id/seats` (+1/−1) · `GET /rosters/:id/access` · `PATCH /rosters/:id/access/:staffId` (approve/decline/suspend/reactivate/remove) · `POST /assignments/:id/release`

**Staff** — `GET /rosters/:id/board` (staff-filtered) · `POST /slots/:id/claim` · `POST /claims/bulk` · `POST /assignments/:id/reconfirm` · `GET /me/shifts`

**Attendance** — `POST /desk/token` (desk device) · `GET /desk/feed` (desk device) · `POST /attendance/scan` (staff) · `POST /attendance/manual` (admin/desk) · `POST /attendance/:id/approve` (roster admin/super admin) · `GET /rosters/:id/attendance?from=&to=` (defaults to current month; `?date=` and `?month=` accepted for compatibility)

**Payments** (roster admin for own roster / super admin for all) — `GET /finance/shifts?from=&to=` (or `?month=` for compatibility) · `PATCH /payments/:id` with `{action: confirm | query | requeue | mark_paid | undo_paid, note?, paymentReference?}` (`mark_paid`/`undo_paid` super admin only) · `POST /payments/bulk` with `{action: confirm | mark_paid, ids[]}` · `GET /finance/export?from=&to=` (super admin, confirmed unpaid only)

Staff-filtered board endpoint **must not send regular-staff names or targeted slots belonging to others** — filtering happens on the server, not in the browser.

---

## 12. Technical approach

- **Frontend:** React + Vite (TypeScript), Tailwind CSS, `lucide-react` icons; installable **PWA** (phone-first for staff, desktop for admin/finance/front desk). The mockups in `mockups/` use these libraries and are the visual reference. Fonts: Manrope.
- **Backend:** serverless functions (Netlify Functions or Cloudflare Workers/Pages Functions) — the browser never talks to the database directly.
- **Database:** **Neon Postgres** via `@neondatabase/serverless` (HTTP for single queries, WebSocket Pool for transactions). Use the **pooled** connection string in the app and the **direct** string for migrations.
- **Auth:** see `NEON_AND_AUTH.md`. Roles and roster membership live in the app's own tables, not in the auth provider.
- **Live updates:** poll every 10–15 s (attendance board, desk feed, slot fill). Fine at this scale; SSE/WebSocket later if wanted.
- **QR scanning in the browser:** camera via `getUserMedia` + a JS QR decoder (e.g. `jsQR` / `html5-qrcode`) or the native `BarcodeDetector` where available.
- **Notifications:** in-app list first (reconfirmation, urgent share, approval). Optional later: email or WhatsApp. **No SMS anywhere (decided)** — login is email + password, and the phone number is only a contact detail on the profile.
- **Time:** store UTC (`timestamptz`), display `Africa/Lagos`.
- **Security:** hash desk-device secrets; never log tokens; bank/account data visible only to owner and Finance; HTTPS only; rate-limit scan endpoint; consider the Nigeria Data Protection Act for personal data (licence numbers, bank details).
- **Backups:** the free tier has limited restore history — schedule a monthly CSV export of attendance and payments (also serves as audit evidence).

---

## 13. Build order

1. **Phase 1 – replace the sheet (Medical Officers only):** schema + auth, invite link and registration, approval queue, roster grid for admin and staff (mark, edit, claim, seats, unit add/remove, targeted share), My shifts.
2. **Phase 2 – attendance and pay:** desk device + rotating QR, scan flow with pick-list, attendance statuses, finance table, confirm/paid, CSV export.
3. **Phase 3 – trust:** device logging/flags, confirm-it's-you tap, selfie at sign-in, manual-entry flagging, reconfirmation notifications.
4. **Phase 4 – more rosters:** Nursing, Pharmacy, Lab, Radiography, each doctor specialty as its own roster; Roster Admin role; roster-specific invite links.
5. **Phase 5 – more hospitals:** hospital switcher, platform admin, per-hospital branding.

Rosters and roles are in the schema from day one; Phase 4 enables all seeded rosters and adds the missing `obgyn` and `surgery` rosters via `db/migrations/005_phase4_rosters.sql`. Phase 5 adds multi-hospital screens and data.

---

## 14. Decisions still open (for the hospital to settle)

- **Lateness policy:** is a late arrival just flagged, or does it reduce pay after a threshold?
- **Grace window:** 15 minutes assumed.
- **Early sign-in window:** 60 minutes before start assumed.
- **Notifications:** in-app only at first — add email or WhatsApp later? (SMS is ruled out.)
- **Full registration vs licence:** one question or two (see §6).
- **Who approves manual sign-ins:** decided — roster admin or super admin; finance cannot approve its own payment evidence.
- **Data retention:** how long to keep selfies, attendance and payment evidence.

---

## 15. Differences between the mockups and the real build

The mockups are clickable prototypes with in-memory data. Known simplifications to **replace** in the real app:
- A fixed demo week instead of a real calendar month with month navigation.
- Four demo rosters (Medical Officers, Pediatrics, Nursing, Pharmacy & Lab) with a simplified profession→roster mapping; in the real app **every specialty and profession is its own roster** and mapping is configurable.
- The "returning user" list is a hard-coded sample; real flow uses actual login.
- Lateness judged by time-of-day against the clock; real app compares against the slot's actual `start_at`.
- QR is a decorative pattern and the scan is a "Simulate scan" button.
- The mockup's "Add unit" form has no pay field (it silently uses ₦20,000) and there is no unit-settings screen. The real app needs both (see §4.2 step 6).
- State resets on refresh; real app persists everything in Neon.
- No real notifications, no persistence of payment status changes by finance (confirm/paid buttons are not wired in the mockup).

---

## 16. Changes since original spec

### Payment improvements — Stage 1 (built)
- Payment statuses use plain labels: `Needs review` (`pending`), `Confirmed`, `Queried` (`disputed`) and `Paid`. `Queried` rows can be re-queued to `Needs review`.
- The payments interface lives at `/admin/finance` in the admin app. There is no separate finance role or finance user; legacy finance roles are removed by migration.
- Roster Admins review completed work for their roster and can `confirm`, `query` (required note) and `requeue`. They cannot see bank details/payment references, export, mark paid or undo paid.
- Super Admins review all rosters and additionally own `mark_paid` (one click, no required reference), `undo_paid` (required note), and CSV export. `mark_paid` records who paid and when; undo clears paid metadata and reference.
- Manual attendance entries store a reason and require approval by a roster admin/super admin before a payment can be confirmed or paid. Editing a manual entry clears approval and resets a `confirmed` payment to `Needs review`; paid payments are left for explicit undo.
- CSV export includes only confirmed unpaid rows. After download, the Super Admin is prompted to bulk-mark exactly those exported rows paid.
- Querying a payment notifies roster admins/super admins. Every approval/transition writes `audit_log` with actor, old/new status, note and relevant metadata.
- Bank details remain visible only to the staff member and Super Admin. Payment APIs redact bank fields and payment references for Roster Admins.
- Schema changes are in `db/migrations/003_finance_improvements.sql` and `db/migrations/004_remove_finance_role.sql` (not in `schema.sql`): `attendance.manual_reason`, `attendance.manual_approved_by`, `attendance.manual_approved_at`, `payments.paid_by`, backfills from `note`/`confirmed_by`, and removal of legacy finance roles.
- Demo seed includes super admin, unit admin, staff, manual-approved, manual-unapproved, queried, confirmed-export and paid scenarios for live checking.

### Payment improvements — Stage 2 (built)
- The five summary tiles are clickable filters and show range totals; `Confirmed` is explicitly labelled as payable now.
- Date range defaults to the current calendar month, with Last 7 days, Last 1 month and Custom start/end date options. The finance API accepts inclusive `from`/`to` date keys (and still accepts `month` for compatibility).
- The admin attendance screen uses the same date range presets and an inclusive `from`/`to` API; older `date` and `month` query parameters remain accepted.
- Status tabs cover All, Needs review, Confirmed, Queried and Paid, with staff search and a unit dropdown.
- Eligible rows support checkbox selection with bulk Confirm for roster/super admins and bulk Mark paid for super admins.
- Rows are grouped by staff with a shift count, subtotal, bank details shown once, copy-account-number button and a warning when the account name clearly differs from the staff name. Bank details stay server-redacted for roster admins.
- The attendance cell shows worked hours, On time/Late (n min)/Left early against the roster grace minutes, a sign-in method badge on every row, desk device name for scanned rows, manual-entry details and approver.
- Rows whose payment amount differs from the slot's admin-set default pay carry a `Custom pay` marker. The API exposes slot pay and grace minutes from existing `slots.pay_ngn` and `hospitals.grace_minutes`; no new migration was needed.
- Demo seed now includes extra `Needs review` rows: a late scanned shift with custom pay, and a scanned shift from before the current month, so date-range and awaiting-review behavior can be tested.

### Payment improvements — Stage 3 (built)
- Payments show the human-readable profession label from `professionLabel()` instead of raw profession slugs, including in staff group headers.
- Money values in tiles, group subtotals, row amounts, bulk actions and export totals are right-aligned and use tabular figures.
- Confirm and Mark paid are labelled `1 · Confirm` / `2 · Mark paid`, with the next available action styled primary and other actions quieter. Disabled actions explain the blocker in a tooltip (for example, approve manual attendance first, confirm first, super admin only, or another action in progress).
- Secondary grey text uses a darker token (`#47515B`) for stronger contrast on white and near-white surfaces.
- Below ~700px the payments table is replaced by a card layout with the same selection, copy, approve, confirm, query, re-queue, mark-paid and undo actions.
- Payments now distinguish loading, load error with retry, no rows in the selected range, and no rows matching current filters with clear-filters; no new schema migration was needed.
