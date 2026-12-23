# MediCare clinic portal

A compact React + Vite clinic appointment demo using Firebase Authentication and Cloud Firestore. The Supabase project was not connected in this version to keep setup quick.

## Run locally

1. In the project root run `npm install` (or install `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `firebase`, and `lucide-react`).
2. In Firebase Console for project `oel-e9ed9`, enable **Authentication → Email/Password** and create a **Firestore Database**.
3. Copy the rules from `firestore.rules` into Firestore → Rules and publish them.
4. Run `npm run dev` and open the URL Vite prints (normally `http://localhost:5173`).
5. Create an account, then book an appointment. Appointments are stored in the Firestore `appointments` collection.

Firebase web settings live in the root `.env` file, which Vite reads automatically. Use `.env.example` for the required variable names. This web API key identifies the Firebase project; it is not an admin credential. Do not add a service account private key to client code.

## Demo modules

- **Patient:** search doctor profiles, see the next opening in their saved weekly availability, book/reschedule/cancel visits, keep allergy information, view prescriptions, and rate completed visits.
- **Doctor:** maintain weekly availability and leave, see a daily booked/free timeline, manage appointment status, and save diagnosis, notes, and prescription details. Prescriptions can be printed.
- **Admin:** view counts and all appointments, filter appointment records, export the filtered list to CSV, manage user roles, and add/remove specializations.

During registration, choose Patient, Doctor, or Admin to demonstrate each module. The selected role is stored in `users/{uid}`. For a real deployment, admin role assignment must be restricted to a trusted server; this quick lab build keeps role selection available for demonstration. Doctor appointment matching uses the doctor profile's name, so register the doctor using the matching name shown in the doctor list.

Appointments, users, availability, leave, consultations, reviews, and specializations are stored in Firestore. Appointment cards can download calendar events as `.ics` files. Doctor profiles and specializations use a short seed list for the demo. Firebase-only implementation: the supplied Supabase project values are not used.
