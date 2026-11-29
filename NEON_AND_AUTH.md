# Working with Neon — and choosing authentication

*Checked against Neon's docs and several 2026 comparisons in November 2026. Free-tier terms change — re-check the numbers when you sign up.*

---

## Part 1 — What you need for Neon

### Accounts and setup
1. **A Neon account** (free, no card needed). Create **one project** for Locum Sync.
2. **Region:** pick the closest one offered in the console to your users and to wherever your functions run. For this app the difference is small.
3. **Two connection strings** from the **Connect** button:
   - **Pooled** (hostname contains `-pooler`) → use this in the running app. It goes through PgBouncer and suits serverless functions.
   - **Direct** (no `-pooler`) → use this **only to run migrations** (`schema.sql`).
4. **Run `schema.sql`** — paste into Neon's SQL Editor, or `psql "<direct string>" -f schema.sql`. (It was tested on Postgres 16: loads cleanly, and the no-overlap, seat-limit and duplicate-claim rules behave as designed.)
5. **Store secrets as environment variables** on your host, never in code or Git:
   - `DATABASE_URL` (pooled) · `DATABASE_URL_DIRECT` (direct)
   - `DESK_TOKEN_SECRET` (random 32+ bytes, signs the rotating QR tokens)
   - auth provider keys (Part 2)

### Driver
- On **Netlify Functions** (or Cloudflare Workers) use **`@neondatabase/serverless`**.
  - `neon()` (HTTP) for single queries — e.g. loading the board.
  - The **WebSocket `Pool`** for anything that needs a **transaction** — e.g. claiming a seat (insert assignment + notification + audit row together).
- Keep database access **server-side only**; the browser calls your API, never Neon.

### Free plan facts that matter here
| Item | Free plan |
|---|---|
| Projects | 100 |
| Compute | 100 CU-hours per project per month |
| Storage | 1 GB per project (Neon's own FAQ; some third-party articles still say 0.5 GB) |
| Over a limit | writes fail until you free space/upgrade; **no data is deleted**, no surprise bill |
| Idle behaviour | database suspends after ~5 minutes idle; the **first query afterwards can take a few seconds** (fine here — optionally have the desk device ping every few minutes during shift hours) |
| Branches | 10 per project — handy for a safe "staging" copy of the data |

At 50–100 users, a few hundred rows a day, you will stay far inside these limits.

### Good habits
- Keep migrations as numbered `.sql` files (or use Drizzle Kit) so changes are repeatable.
- **Monthly CSV export** of attendance and payments — evidence for finance and a backup, since free plans keep limited restore history.
- Treat `staff.account_number` as sensitive: only return it to the owner and Finance.

---

## Part 2 — Authentication options

**What the app needs from auth:** email + password login (**no SMS or phone-number login — decided**), password reset, optional Google sign-in, sessions that work in a phone browser/PWA, and a stable user id to store in `staff.auth_user_id`. **Roles are not handled by the auth provider** — they live in `roster_access` and `hospital_roles`.

### Options compared

| Option | Where user accounts live | Free at your size? | Good | Watch out |
|---|---|---|---|---|
| **1. Neon Auth (managed Better Auth)** ⭐ | **Inside your own Neon database** (`neon_auth` schema) | Included in Neon plans, measured in monthly active users — confirm the free-plan allowance in the console | Same account as your database; Neon runs the auth service and sends verification/reset emails; email+password, Google and other OAuth, email OTP, magic links; users are queryable with SQL | MFA/two-factor is listed as *not yet available* on the managed service; newer product, so check its status page/docs when you start |
| **2. Better Auth, self-hosted** | Your Neon database | Free (MIT open source), unlimited users | Full control and all plugins; same API as option 1 | You run it inside your own functions and set up your own email sending |
| **3. Clerk** | Clerk's servers | Yes — free tier covers far more than 100 users (sources quote 10K MAU or 50K monthly retained users) | Fastest to set up, polished drop-in sign-in screens | Data lives on a third party; MFA/passkeys need the paid plan; harder to migrate away later |
| **4. Firebase Authentication (auth only)** | Google | Yes — free up to 50K MAU | Mature, generous; email/password free | Phone/SMS sign-in is billed per SMS; ties you to Google Cloud; you'd run Firebase beside Neon |

**Not recommended:** Supabase Auth (you're avoiding Supabase) and Auth.js/NextAuth (now in maintenance mode — its team joined Better Auth).

### Recommendation
**Option 1, Neon Auth, with email + password** (plus Google sign-in if staff want it). It keeps everything in one place, costs nothing at this scale, and your user ids sit next to your data. If you later need something it doesn't offer, move to option 2 — it's the same library underneath.

### How auth connects to the app
1. Person opens an invite link → signs up or logs in with the auth provider.
2. Server receives the provider's **user id** → finds or creates the row in `staff` (`auth_user_id` = that id).
3. For a new person, registration form data fills the `staff` row; a `roster_access` row is created as `pending`.
4. Every API call: verify the session → load `staff` → check role/roster membership in the database → answer. **Never trust the browser for permissions.**
5. **Front-desk device** is *not* a user: it has its own `desk_devices` row and secret and can only request QR tokens and read the arrivals feed.
6. **Credential sharing** (a doctor lending their login) can't be solved by the auth provider alone — see `APP_SPEC.md` §8 (device logging, confirm tap, selfie).

### Email notes (no SMS)
- Verification and password-reset emails are needed for email/password login. Neon's managed auth handles sending; with self-hosted or other providers you'll need an email sender (many have free tiers).
- SMS is not used anywhere: not for login codes, not for notifications. The phone number collected at registration is only a contact detail for admins.
