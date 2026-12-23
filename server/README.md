# MediCare API setup

1. Copy `server/.env.example` to `server/.env`, put the downloaded Admin SDK key file in `server/serviceAccount.json`, and fill in the project ID and exact frontend origins. Never put the service account JSON in `VITE_*` variables.
2. Run `npm run seed:admin` once to create the configured administrator profile. Run `npm run list:accounts` to compare every Firebase Auth account with its Firestore role, or `npm run list:privileged` for only admin and doctor profiles. Review the output before changing account status.
3. Run `npm run server` to start the API on port 8787. The Vite development server proxies `/api` to it. On Vercel, the `/api/:path*` rewrite sends API requests to one serverless function, `api/handler.js`, which restores the original route before Express handles it. Same-origin `/api` requests work without `VITE_API_URL`. Configure the Vercel server environment variables `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON` (the full service account JSON), and `FRONTEND_ORIGINS` with the exact production website origin, then redeploy.
4. Publish the root `firestore.rules` in Firebase Console → Firestore Database → Rules. Every browser read and write is denied; the API uses the Admin SDK.

The admin seed is the only way to create an administrator. Public registration always creates a patient. Doctors are created by an authenticated admin through `POST /api/data/users`; other roles are rejected.

## API route protection

| Route | Protection |
| --- | --- |
| `GET /api/health` | Public health check; returns no account data. |
| `POST /api/register` | Valid Firebase ID token; creates a patient profile only. Any submitted role is ignored. |
| `GET /api/me` | Valid token, existing profile, active account, recognized role. |
| `GET /api/data/:collection` | Valid token, active account and recognized role; results filtered to role and ownership. |
| `GET /api/data/:collection/:id` | Valid token, active account and record ownership (or admin). |
| `POST /api/data/:collection` | Valid token plus collection-specific role and ownership; doctors can only be created by admins. |
| `PATCH /api/data/:collection/:id` | Valid token, active account, record ownership and field allowlist. Role changes are rejected. |
| `DELETE /api/data/:collection/:id` | Valid token, active admin; only specialization deletion is supported. |
| `GET /api/admin/accounts` | Valid active admin token. |
| `GET /api/doctor/appointments` | Valid active doctor token; returns appointments assigned to that doctor. |
| `GET /api/patient/records` | Valid active patient token; returns appointments owned by that patient. |
