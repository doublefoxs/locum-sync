# Finance screen improvements

Task: improve the Finance screen. Read `APP_SPEC.md`, `schema.sql` and the current Finance code first. Before coding, give me a short plan listing any schema changes, and wait for my OK on those. Do the work in the three stages below, and tell me when each stage is finished so I can test it.

## Hard rules (unchanged)

- Permissions are enforced on the server, not just hidden in the UI.
- Bank details are visible only to finance, the owner and super admin.
- Every status change and approval writes to `audit_log` (who, when, old and new value, note).
- Money is only ever set by admin-defined pay, never typed into this screen.
- Keep any schema migration in a separate migration file. Do not edit `schema.sql`, which has already been run in Neon.

## Stage 1: trust and safety (do first)

1. **Manual entries must not reach payment unreviewed.** A row with a manual sign-in or sign-out starts as "Needs review" and cannot be confirmed or paid until an authorised person approves it. Show who made the manual entry, the reason they gave, and who approved it and when. If the reason isn't stored yet, add it, with a migration.
2. **Add "Query / Reject" next to Confirm.** It requires a note, moves the row to a "Queried" state, hides Mark paid for it, and notifies the admin in-app. Also add a way to put a queried row back in the queue after the admin fixes the attendance.
3. **Rename statuses to plain labels:** Needs review, Confirmed, Queried, Paid. Use the same words on the summary cards and the row pills.
4. **Paid rows** show the paid date, who marked it paid and an optional payment reference. Add an "Undo paid" action, available only to finance or super admin, that requires a note and is audit-logged.
5. **"Export batch" must say what it exports,** for example "Export confirmed (n) · ₦total". It exports only confirmed, unpaid rows. Paid, queried and unreviewed rows never appear in it. After the export, offer to mark those rows as paid, with a confirmation step.

## Stage 2: usability at 50–100 staff

6. **Summary cards:** show Needs review, Confirmed (payable now), Queried and Paid, plus a month total. Clicking a card filters the table. Show the count and the amount on each.
7. **Filters and bulk actions:** status tabs, a staff search and an optional unit filter. Row checkboxes with bulk "Confirm selected" and "Mark selected paid", only for rows that are eligible.
8. **Group rows by staff:** staff header with the subtotal, bank details shown once per group, with a copy button on the account number. Show a mismatch warning if account name and staff name clearly differ, if we hold the account name.
9. **Attendance column:** show hours worked, an On time / Late (n min) / Left early marker based on the grace settings, and the sign-in method (QR scan or Manual) as a badge on every row. Keep the desk device name for scanned rows.
10. **Custom pay marker:** mark rows whose pay differs from the unit default with a small "custom pay" marker.

## Stage 3: polish

11. Show the profession label ("Medical Officer"), never the raw slug.
12. Right-align money columns and use tabular figures.
13. Make Confirm and Mark paid look like two steps of one sequence: one primary style for the next action, quieter styles for the rest. Disabled actions need a tooltip explaining why.
14. Check contrast on the secondary grey text.
15. Below about 700px, switch the table to a card layout. All actions must still work.
16. Add empty, loading and error states.

## Spec upkeep

At the end of each stage, update `APP_SPEC.md` so it matches what you built: the new statuses (Needs review, Confirmed, Queried, Paid), manual-entry approval, query/reject, undo paid, export rules and any schema changes. Add a short "Changes since original spec" entry listing what changed and why. Don't touch `implementation.md`, which is superseded.

## When you finish a stage

Run the app and do a live check of each changed behaviour with the demo data, including:

- a manual entry going through approval
- a query and a re-queue
- a bulk action
- an export
- an undo of a paid row

List what you tested and what you didn't. Don't claim something works unless you ran it.
