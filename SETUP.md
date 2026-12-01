# Locum Sync setup

Configured for One Health Medical Centre with all Phase 4 rosters enabled: `medical-officers`, `pediatrics`, `cardiology`, `obgyn`, `surgery`, `nursing`, `pharmacy`, `laboratory`, and `radiography`.

## 1. Neon database

1. Create a Neon project.
2. Run `db/roles.sql`, then `schema.sql` in the Neon SQL editor.
3. Enable Neon Auth and copy its Auth URL.

## 2. Environment

Create `.env` and set:

- `DATABASE_URL` — pooled connection string for the `locum_app` role.
- `DATABASE_URL_DIRECT` — direct owner connection string, used only by migrations/setup.
- `NEON_AUTH_BASE_URL` — Neon Auth URL from the Neon console.
- `BOOTSTRAP_SUPER_ADMIN_EMAIL` — email that becomes the first super admin after sign-up.
- `LAUNCH_ROSTER_SLUGS` — comma-separated enabled rosters; keep all nine Phase 4 slugs listed above.
- `DESK_TOKEN_SECRET` — secret used to sign front-desk session tokens (also set this in Netlify for production).
- `RESEND_API_KEY` — optional. Resend API key used to send transactional email.
- `EMAIL_FROM` — optional. Verified sender, for example `Locum Sync <notifications@yourdomain.com>`.
- `APP_URL` — optional. Public site URL used in email links; defaults to `https://locum-booking.netlify.app`.

### Email notifications

Email is best-effort and never blocks the action that triggered it. If `RESEND_API_KEY` or `EMAIL_FROM` is missing, Locum Sync logs the skipped message and continues; in-app notifications still work.

When both are set, these events send email:

- A new access request emails the roster admins.
- Approving or reactivating access emails the staff member.
- Cancelling a shift or making a claim vacant emails the affected staff member.

Resend requires `EMAIL_FROM` to use a domain verified in that Resend account. For a local demo you can leave both variables unset.

## 3. Local development

```bash
npm install
npm run dev
```

Open `http://localhost:8888`. Netlify CLI proxies `/api` to the function and serves the Vite app.

Useful checks:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## 4. Demo data

After `schema.sql` and all files in `db/migrations/` have been applied:

```bash
npm run seed:demo
```

The seed is idempotent and resets these demo credentials:

| Role | Email | Password |
|---|---|---|
| Super admin (review + pay) | `demo-admin@locumsync.test` | `DemoPass123!` |
| Unit admin (review + confirm only) | `demo-unit-admin@locumsync.test` | `DemoPass123!` |
| Staff | `demo-staff@locumsync.test` | `DemoPass123!` |

There is no finance role or finance login. Roster admins review and confirm completed work; only super admins see bank details, export payment batches, mark paid and undo paid.

It also seeds roster access, non-zero unit pay rates, slots, assignments, QR and manual attendance, pending/confirmed/paid payments (including late-scan, custom-pay and pre-current-month `Needs review` rows for date-range testing), and one front-desk device:

- Device ID: `d0000000-0000-4000-8000-000000000001`
- Device secret: `demo-desk-secret`

Use the device ID and secret on `/desk`.

Payments and admin attendance default to the current calendar month. Both screens offer **This month**, **Last 7 days**, **Last 1 month** and **Custom** ranges; the APIs accept inclusive `from`/`to` date keys.

## 5. First admin

1. Open the hospital invite link from the roster admin settings.
2. Sign up and request to join. New registrations must include bank name, account number and account name.
3. Use the bootstrap email above so the account is promoted to super admin.
4. Approve other requests from **Staff pool**.

Admins can switch rosters from the header, board, staff pool and attendance screens. Generic hospital invite links let new staff choose a roster; roster-specific links preselect one.

## 6. Deploy to Netlify

1. Create a Netlify site from this repository.
2. Add the same environment variables in Netlify site settings.
3. Build command: `npm run build`. Publish directory: `dist`. Functions directory: `netlify/functions`.
4. Deploy. The SPA redirect and `/api/*` function routing are already configured in `netlify.toml` and `api.mts`.

The PWA is installable. `/api` requests are always fetched from the network and are never cached offline.
