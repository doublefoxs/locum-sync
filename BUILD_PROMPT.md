# Build prompt for DeepSeek (paste this first, then attach the files)

---

You are a senior full-stack engineer. Build **Locum Sync**, a locum-shift scheduling and attendance app for a Nigerian hospital (50–100 users). I'm attaching:

1. `APP_SPEC.md` — the complete specification (roles, flows, screens, rules, API, stack). **This is the source of truth.**
2. `schema.sql` — the Neon Postgres schema. Use it as-is; propose changes explicitly rather than silently editing it.
3. `NEON_AND_AUTH.md` — how to connect to Neon and the authentication approach.
4. `mockups/LocumSyncApp.jsx` — a working React prototype of the UI and interactions. Match its look, layout and behaviour. (The other files in `mockups/` are earlier iterations; ignore them unless I ask.)
5. `reference/original-rota-sheet.png` — the Google Sheet this replaces.

## Stack (fixed)
- React + Vite + TypeScript, Tailwind CSS, `lucide-react`, Manrope font. Installable PWA.
- Netlify Functions (TypeScript) for the API. **Neon Postgres** via `@neondatabase/serverless`; pooled URL in the app, direct URL for migrations only.
- Auth: Neon Auth (managed Better Auth) with email + password. Roles live in my tables, not the auth provider.
- No SMS, no other paid services. Everything must run on free tiers.

## Non-negotiable rules
- All permissions are enforced **on the server**. The staff roster endpoint must never return regular-staff names or other people's targeted slots.
- Claiming a seat runs in one transaction; rely on the database constraints (seat limit, no overlapping shifts) and map their errors to friendly messages. A slot with pay 0 is not claimable.
- Times are UTC in the database, shown in Africa/Lagos. Pay is whole naira and is set by the admin in the app (unit default, overridable per slot) — never hard-coded.
- Bank/account data is returned only to its owner and Finance.
- Audit-log every change to slots, access, attendance and payments.
- Never put secrets in client code or Git.

## How to work
1. **Do not build everything at once.** Follow the phases in `APP_SPEC.md` §13. Start with **Phase 1** only.
2. Before coding, reply with: the folder structure, the list of API routes you'll implement for this phase, and any questions where the spec is ambiguous or I need to choose. Wait for my answers.
3. Then deliver complete, runnable files (not fragments), with a short "how to run and deploy" note and how to test each feature.
4. After each phase, stop and wait for me before starting the next.

## Please ask me before assuming
- Anything in `APP_SPEC.md` §14 (open decisions).
- Which professions get their own roster at launch.

---
