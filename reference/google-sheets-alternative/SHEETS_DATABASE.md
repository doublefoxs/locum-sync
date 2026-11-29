> **NOT THE CURRENT PLAN** — the project uses Neon Postgres (see `../../NEON_AND_AUTH.md` and `../../schema.sql`). This Google Sheets design is kept only in case you reconsider it.

# Google Sheets as the database

**Decision:** the database is a Google Sheet (replacing Neon). This file explains how to make that safe, what it costs you in trade-offs, and how to set it up. The tab layout is in `database-template.xlsx`; the original SQL design in `reference/neon-alternative/schema.sql` is the logical model each tab mirrors.

*Google limits below were checked against Google's own pages on 24 Nov 2026. Re-check if you grow.*

---

## 1. Architecture

```
 Phone / desktop browser                     Google (hospital-owned account)
 ┌───────────────────────┐   HTTPS POST   ┌────────────────────────────┐    ┌──────────────────┐
 │ React PWA             │ ─────────────► │ Apps Script "web app"      │ ─► │ Google Sheet     │
 │ hosted free on Netlify│ ◄───────────── │ (the ONLY thing that       │ ◄─ │ (the database;   │
 │ / Cloudflare Pages    │     JSON       │  touches the Sheet)        │    │  private, 16 tabs)│
 └───────────────────────┘                └────────────────────────────┘    └──────────────────┘
        no secrets here                    checks sign-in, roles, rules,
                                           takes a lock, writes, audit-logs
```

- **Frontend**: the React app from the mockups, installed as a PWA. Static files only. Hosted on Netlify (or Cloudflare Pages / GitHub Pages). It must be a normal web page, **not** served from inside Apps Script, because Apps Script pages run in a sandboxed frame that blocks the phone camera needed for QR scanning.
- **Backend**: one **Apps Script web app** bound to the Sheet. Deployed as *Execute as: Me* and *Who has access: Anyone*; every request must carry a verified sign-in token or it is rejected.
- **Database**: the Sheet. Nobody but the owning account and the script ever opens it.

### Why Apps Script and not "Netlify functions calling the Sheets API"
Google's Sheets API allows **300 reads and 300 writes per minute per project, and only 60 per minute per user per project.** A server using one service account counts as **one user**, so the whole hospital would share 60 requests a minute — a few dozen phones polling would exhaust it and start returning 429 errors. Apps Script reads the Sheet through its built-in spreadsheet service rather than that API, and it also has real **locks** (§3). It stays free.

---

## 2. Trade-offs you accept (honest list)

| Compared with a real database | What it means here | How we handle it |
|---|---|---|
| No transactions or constraints | The database can't stop two people taking the last seat, or an overlapping shift | The backend enforces every rule **inside a script-wide lock** (§3) |
| Slower | Each call takes roughly 0.5–3 s; first call after idle can be slower | Cache the board for ~10 s; the UI shows "claiming…" states |
| Writes are serialised | Under the lock only one claim runs at a time | Fine for 50–100 users; bulk claims go in **one** call; client auto-retries |
| 30 simultaneous executions per user | All requests run as the owner, so at most 30 at once | Poll every 15–20 s with random jitter; pause polling when the tab is hidden; serve the board from cache |
| Hand-edits are possible | Anyone with Sheet access can break a row | Keep the Sheet owner-only; rule 7 in the workbook's `_READ_ME` tab |
| Size | Ten million cells per spreadsheet — years of headroom at this scale | Archive a year's Attendance/Payments to a separate file annually |

Benefits you gain: admins and finance can see and export the data in a familiar tool, built-in **version history** (File → Version history) for recovery, and nothing to pay for or sign up to beyond the Google account.

**When to move to a real database:** several hundred active users, many claims at the same second, or you want live (push) updates. The tab layout maps one-to-one to the SQL in `reference/neon-alternative/`, so migration is an import, not a redesign.

---

## 3. Rules that used to be database constraints (now backend code)

Every write action in Apps Script follows the same shape:

```
verify sign-in token  →  load the person  →  check their role/roster access
→ lock = LockService.getScriptLock(); lock.waitLock(20000)     // one writer at a time
→ read the tabs it needs (one getValues per tab)
→ validate the rules below
→ append / update rows (batched setValues), write an AuditLog row
→ SpreadsheetApp.flush(); lock.releaseLock()
→ clear the board cache; return JSON
```

`getScriptLock()` guards a section so it cannot run simultaneously "regardless of the identity of the user" (Google's wording), which is what makes claims safe. If the lock can't be obtained in time, return a "busy, retrying" response and let the client retry once or twice.

### Claim rules (checked together, inside the lock)
1. Slot exists, is not cancelled, and is **visible** to this person (broadcast on a roster where they are `active`, or targeted at them).
2. **Pay is set** (`pay_ngn` > 0).
3. **Seats left**: count Assignments for the slot with a seat-holding status (`booked`, `pending_reconfirmation`, `checked_in`, `completed`, `no_show`) is below `capacity`.
4. **No duplicate**: this person doesn't already hold a seat on this slot.
5. **No overlap**: none of their live assignments (`booked`, `pending_reconfirmation`, `checked_in`) has a time range crossing this slot's `[start_at, end_at)` — across *all* rosters. This is why `Assignments` keeps its own copy of `start_at`/`end_at`: it avoids a join on every check.
6. For a **bulk claim**, validate **every** cell first; either claim all or return which ones failed and why — don't half-apply.

When an admin changes a slot's time or pay, in the same locked call: bump `version`, update the copied `start_at`/`end_at` on its Assignments, set claimants to `pending_reconfirmation`, write Notifications.

### Illustrative sketch of the claim core (untested — Apps Script could not be run while writing this)

```javascript
function claimSlots(me, slotIds) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok:false, error:'busy' };
  try {
    const slots = readTab('Slots'), asg = readTab('Assignments');   // arrays of objects
    const SEAT = ['booked','pending_reconfirmation','checked_in','completed','no_show'];
    const LIVE = ['booked','pending_reconfirmation','checked_in'];
    const problems = [], toAdd = [];
    for (const id of slotIds) {
      const s = slots.find(x => x.id === id);
      if (!s || s.cancelled_at)                      { problems.push([id,'gone']); continue; }
      if (!canSee(me, s))                            { problems.push([id,'not_allowed']); continue; }
      if (!(Number(s.pay_ngn) > 0))                  { problems.push([id,'no_pay']); continue; }
      const held = asg.filter(a => a.slot_id === id && SEAT.includes(a.status));
      if (held.length >= Number(s.capacity))         { problems.push([id,'full']); continue; }
      if (held.some(a => a.staff_id === me.id))      { problems.push([id,'already']); continue; }
      const clash = asg.concat(toAdd).some(a => a.staff_id === me.id && LIVE.includes(a.status)
                      && a.start_at < s.end_at && s.start_at < a.end_at);   // ISO strings compare correctly
      if (clash)                                     { problems.push([id,'overlap']); continue; }
      toAdd.push({ id:Utilities.getUuid(), slot_id:id, staff_id:me.id, status:'booked',
                   claimed_at:nowIso(), slot_version_confirmed:s.version,
                   start_at:s.start_at, end_at:s.end_at, created_at:nowIso() });
    }
    if (problems.length) return { ok:false, problems };            // all-or-nothing
    appendRows('Assignments', toAdd);
    audit(me, 'slot.claim', 'slot', slotIds.join(','));
    SpreadsheetApp.flush();
    cache.remove('board:*');                                       // invalidate cached boards
    return { ok:true, claimed: toAdd.length };
  } finally { lock.releaseLock(); }
}
```

### The rotating QR code
```javascript
// desk device asks for a token every ~20s
function deskToken(deviceId) {
  const window = Math.floor(Date.now() / 20000);
  const sig = Utilities.computeHmacSha256Signature(deviceId + ':' + window, SECRET);   // SECRET in Script Properties
  return deviceId + '.' + window + '.' + Utilities.base64EncodeWebSafe(sig);
}
// on scan: recompute for the current and previous window; accept if the signature matches
```
Keep the secret in **Script Properties** (Project settings), never in the frontend or the Sheet.

---

## 4. Sheet conventions (the workbook already follows these)

- **Plain-text columns**: every `*_at`, `slot_date`, `default_start`, `phone`, `account_number`, `license_number`. Otherwise Sheets turns `0123456789` into `123456789` and quietly reformats timestamps. (Select column → Format → Number → Plain text if the import didn't keep it.)
- **Times** are UTC ISO strings, e.g. `2026-11-20T07:00:00Z`. They sort and compare correctly as text. The app shows Africa/Lagos.
- **IDs** are UUIDs from `Utilities.getUuid()`.
- **Booleans** are real TRUE/FALSE.
- **Soft deletes**: never delete rows — set `status`, `archived_at` or `cancelled_at`. `AuditLog` is append-only.
- **No formulas as source of truth** — the script writes plain values. (Admins may build their own reporting tabs/formulas in a *separate* spreadsheet, never in this one.)
- **Read once, write in batches**: read a whole tab with one `getValues()`, write with one `setValues()` — hundreds of single-cell calls would be very slow.
- **Header row is the schema**: the script finds columns by header name, so column order can change safely but names must not.

---

## 5. Security and privacy

- The Sheet holds **bank account numbers and licence numbers** (Nigeria Data Protection Act applies). Keep it **private to one hospital-owned Google account**, with 2-step verification on. Don't use a personal account that someone could leave with.
- Do **not** share the Sheet with staff or admins. They use the app; the app decides what each role sees. (If finance wants to browse it directly, share a *separate export*, not this file.)
- Apps Script access is "Anyone" only so the app can reach it. Safety comes from the **per-request sign-in token** check — an unauthenticated call must return nothing but an error. Tokens never go in URLs; send them in the POST body.
- Return bank details only to the owner and to finance. Return regular-staff names on the board only to admins.
- Secrets (QR signing key, desk device secrets) live in Script Properties; desk device secrets are stored hashed.
- **Backups**: a time-driven trigger copies the spreadsheet to a "Backups" Drive folder weekly (Apps Script triggers get 90 min/day on a free account — plenty). Plus version history, plus a monthly CSV of Attendance and Payments for finance.
- Every change to slots, access, attendance and payments writes an `AuditLog` row.

---

## 6. Limits that apply (Google, checked 24 Nov 2026)

| Limit | Value |
|---|---|
| Sheets API (not used by Apps Script reads) | 300/min per project, 60/min per user per project, no daily cap — this is why we don't call it from Netlify |
| Apps Script simultaneous executions | 30 per user, 1,000 per script |
| Apps Script URL fetch (used to verify Google sign-in tokens) | 20,000/day on a gmail.com account, 100,000/day on Workspace — cache verified tokens to use almost none |
| Apps Script runtime per call | 6 minutes (ours take seconds) |
| Apps Script triggers | 90 min/day on a gmail.com account, 6 h/day on Workspace |
| Script-wide lock | One guarded section at a time, regardless of who calls |

---

## 7. Setup steps (about 30 minutes)

1. **Pick the owning Google account** — a hospital-owned one (e.g. `locum@yourhospital…`), with 2-step verification.
2. **Import the workbook**: Google Drive → New → File upload → `database-template.xlsx` → open → *File → Save as Google Sheets*. Rename it "Locum Sync DB". Check the plain-text columns (§4).
3. **Open Extensions → Apps Script** from that Sheet. Paste in the backend code (built in Phase 1 by DeepSeek from `APP_SPEC.md`).
4. **Project settings → Script properties**: add the QR signing key, your Google OAuth client id (see `AUTH_AND_HOSTING.md`), and any other secrets.
5. **Deploy → New deployment → Web app**: *Execute as: Me*, *Who has access: Anyone*. Copy the `/exec` URL.
6. **Put that URL in the frontend's environment config** and deploy the frontend to Netlify.
7. **Create your own staff row, then add yourself to `HospitalRoles` as `super_admin`** (one manual row, once). Everyone else is created through the app.
8. **Set the weekly backup trigger.**

**Do a one-hour spike first (before building features):** a hello-world page on Netlify that POSTs `{action:'ping'}` to the `/exec` URL and shows the reply. Apps Script web apps answer with a redirect, so the request should be a plain `POST` with `Content-Type: text/plain` (a JSON string body) and the token in the body rather than a custom header — that avoids browser pre-flight problems. This pattern is widely used, but it is the one thing I couldn't test from here, so prove it works with your account before committing.
