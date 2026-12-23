import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { initializeFirebaseAdmin } from './firebaseConfig.js';

dotenv.config({ path: fileURLToPath(new URL('./.env', import.meta.url)) });

function init() {
  initializeFirebaseAdmin();
  return { auth: getAuth(), db: getFirestore() };
}

const command = process.argv[2];
if (!['seed-admin', 'list-privileged', 'list-accounts'].includes(command)) throw new Error('Use seed-admin, list-privileged or list-accounts.');
const { auth, db } = init();

if (command === 'seed-admin') {
  const email = process.env.SEED_ADMIN_EMAIL?.trim(), password = process.env.SEED_ADMIN_PASSWORD, name = process.env.SEED_ADMIN_NAME?.trim();
  if (!email || !password || password.length < 12 || !name) throw new Error('Set SEED_ADMIN_EMAIL, SEED_ADMIN_NAME, and a 12+ character SEED_ADMIN_PASSWORD in server/.env.');
  let user;
  try { user = await auth.getUserByEmail(email); }
  catch (error) { if (error.code !== 'auth/user-not-found') throw error; user = await auth.createUser({ email, password, displayName: name, emailVerified: false, disabled: false }); }
  await db.collection('users').doc(user.uid).set({ name, email, role: 'admin', active: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  console.log(`Admin profile seeded for ${email} (${user.uid}).`);
} else if (command === 'list-privileged') {
  const users = await db.collection('users').where('role', 'in', ['admin', 'doctor']).get();
  if (users.empty) console.log('No admin or doctor profiles were found.');
  else {
    console.log('Role | Name | Email | UID | Active');
    for (const item of users.docs) { const x = item.data(); console.log(`${x.role} | ${x.name || '(name missing)'} | ${x.email || '(email missing)'} | ${item.id} | ${x.active === false ? 'no' : 'yes'}`); }
  }
} else {
  let token;
  console.log('Auth email | Profile name | Firestore role | Active | UID');
  do {
    const page = await auth.listUsers(1000, token);
    const refs = page.users.map(user => db.collection('users').doc(user.uid));
    const profiles = refs.length ? await db.getAll(...refs) : [];
    for (let i = 0; i < page.users.length; i++) {
      const user = page.users[i], profile = profiles[i];
      const row = profile?.exists ? profile.data() : {};
      console.log(`${user.email || '(no email)'} | ${row.name || '(no profile)'} | ${row.role || 'no profile'} | ${user.disabled || row.active === false ? 'no' : 'yes'} | ${user.uid}`);
    }
    token = page.pageToken;
  } while (token);
}
