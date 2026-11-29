> **NOT THE CURRENT PLAN** — the project uses Neon. See `../../NEON_AND_AUTH.md` for sign-in options. Kept only in case you reconsider the Google Sheets design.

# Sign-in options and hosting (with Google Sheets as the database)

*Replaces the Neon-specific auth guide. Neon Auth/Better Auth stored its users inside a Neon database, so it no longer applies. Prices/limits checked in November 2026.*

## What the app needs from sign-in
- Prove **who the person is**; the app stores that id in `Staff.auth_user_id`.
- **No SMS** (decided). Email-based only.
- Roles and roster membership live in the Sheet (`RosterAccess`, `HospitalRoles`), **not** in the sign-in provider.
- Works on a phone browser / installed PWA.

## Options

| | A. Google Sign-In ⭐ | B. Firebase Auth (email + password) | C. Passwords stored in the Sheet |
|---|---|---|---|
| How people log in | "Continue with Google" | Email + password (reset by email) | Email + password |
| Cost | Free | Free up to 50,000 monthly users (email/password has no per-SMS cost) | Free |
| Who must have what | Every user needs a Google account (most Nigerian doctors have Gmail) | Just an email address | Just an email address |
| Passwords you must protect | **None** — Google holds them | None — Firebase holds them | **You** hold them in the Sheet — high risk |
| Extra services | None | One more (Firebase project) | None |
| Backend check in Apps Script | Verify the Google ID token (`tokeninfo` call, then cache result) | Verify Firebase ID token (Identity Toolkit lookup call, cache) | Hash/compare yourself |
| Password reset / lockouts | Google handles | Firebase emails the reset link | You'd have to build it — Apps Script email is capped (~100/day on a gmail.com account) |
| `auth_user_id` | Google account id (`sub`) | Firebase `uid` | your own id |

**Recommendation: A (Google Sign-In)** — simplest, nothing to pay for, no passwords to leak, and it fits naturally with a Google-based backend. **Choose B instead if some staff don't have Google accounts** and you want classic email + password. **Avoid C**: storing passwords in a spreadsheet is the weakest design, and building safe reset and lockout yourself is not worth it.

### Flow with option A
1. Person opens the invite link → taps *Continue with Google* (Google Identity Services button in the React app).
2. The browser receives a Google **ID token** and sends it in the body of every call to the Apps Script `/exec` URL.
3. Apps Script verifies the token (audience must equal your OAuth client id; not expired), caches the result for a few minutes, and reads the Google account id.
4. It finds the matching `Staff` row (or, for a new person, the registration form creates it), then checks roles in the Sheet. **The browser's claim about its role is never trusted.**
5. The front-desk device is **not** a person. It has its own `DeskDevices` row and secret and can only request QR tokens and read the arrivals feed.

Setup for A: in Google Cloud Console create an **OAuth client id (Web)**, add your Netlify domain as an authorised JavaScript origin, and store the client id in Script Properties and the frontend config. No billing needed.

### The proxy problem is separate
Sign-in proves the *account*, not who is holding the phone. See `APP_SPEC.md` §8 (device logging, confirm tap, selfie) for what to add.

## Hosting the frontend
- **Netlify** (free) is fine: static build of the React app, HTTPS, installable PWA. **Cloudflare Pages** and **GitHub Pages** work equally well — pick whichever you already use.
- Netlify Functions are **not needed** any more; the Apps Script web app is the backend.
- The frontend holds no secrets. It knows only the Apps Script `/exec` URL and the Google OAuth client id (both safe to expose).
- Serve it as a normal HTTPS page so the phone **camera** works for QR scanning (this is why the UI is not hosted inside Apps Script).
