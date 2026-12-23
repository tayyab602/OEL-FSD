# MediCare clinic portal

A compact React + Vite clinic appointment demo using Firebase Authentication and Cloud Firestore. The Supabase project was not connected in this version to keep setup quick.

## Run locally

1. In the project root run `npm install` (or install `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `firebase`, and `lucide-react`).
2. In Firebase Console for project `oel-e9ed9`, enable **Authentication → Email/Password** and create a **Firestore Database**.
3. Copy the rules from `firestore.rules` into Firestore → Rules and publish them.
4. Run `npm run dev` and open the URL Vite prints (normally `http://localhost:5173`).
5. Create an account, then book an appointment. Appointments are stored in the Firestore `appointments` collection.

Firebase web settings live in `client/.env` and are read by Vite from the root project. This web API key identifies the Firebase project; it is not an admin credential. Do not add a service account private key to client code.

## Notes

- Login and account creation use Firebase Authentication.
- Appointments are written to Firestore and update live in the dashboard.
- The doctor cards are a short catalog stored in the frontend for the demo. Appointment records persist in Firestore.
- The current UI is patient-facing. It does not implement admin approval, clinical records, or doctor management.
- Firebase-only implementation: the provided Supabase project reference/key are not used.
