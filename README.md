# Locum Sync — project bundle

Everything needed to hand this project to a developer or an AI coding assistant (e.g. DeepSeek). **The database is Neon Postgres.**

| File | What it is |
|---|---|
| **`APP_SPEC.md`** | **The complete description of the app** — purpose, roles, journeys, screens, business rules, data model summary, API, stack, build order, open decisions. Start here. |
| **`schema.sql`** | Neon/Postgres database: tables, enums, constraints (no overlapping shifts, seat limits), triggers, a view, and seed data for One Health. Tested on Postgres 16. Pay is not seeded — the admin sets it in the app. |
| **`NEON_AND_AUTH.md`** | What you need to set up Neon (connection strings, driver, free-plan limits) and the authentication options compared, with a recommendation. No SMS. |
| **`BUILD_PROMPT.md`** | A ready-to-paste prompt for DeepSeek that sets the rules and asks it to build in phases. |
| `implementation.md` | Earlier planning draft. Kept for history; **`APP_SPEC.md` supersedes it** where they differ. |
| `mockups/LocumSyncApp.jsx` | **The main prototype** — all roles connected (join → approve → pick shifts → sync attendance → finance). The visual and interaction reference. |
| `mockups/` (others) | Earlier iterations of individual screens. |
| `reference/original-rota-sheet.png` | The Google Sheet rota this app replaces. |
| `reference/google-sheets-alternative/` | A worked-out design for using Google Sheets as the database instead (workbook template + notes). **Not the current plan**; kept in case you reconsider. |

## Using it with DeepSeek
1. Open a new chat. Paste `BUILD_PROMPT.md`.
2. Attach `APP_SPEC.md`, `schema.sql`, `NEON_AND_AUTH.md` and `mockups/LocumSyncApp.jsx`.
3. Let it propose the Phase 1 plan, answer its questions, and build **one phase per conversation**. `LocumSyncApp.jsx` is large (~74 KB) — if the model struggles, give it the spec plus just the component it is building.

## Before you start building
- Create the Neon project and run `schema.sql` using the **direct** connection string (see `NEON_AND_AUTH.md`).
- Pay rates are not hard-coded anywhere: the admin sets each unit's default pay (and can override it per slot) inside the app.
- Decide the open items in `APP_SPEC.md` §14 (lateness policy, grace window, notifications).

## Mockup note
The mockups run in a Claude artifact or any React + Tailwind setup (`react`, `lucide-react`). They use in-memory data — see `APP_SPEC.md` §15 for exactly what is simplified.
