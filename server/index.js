import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { canAccessRecord, createIdentityMiddleware, parsePublicRegistration, roleGuard } from './security.js';
import { initializeFirebaseAdmin } from './firebaseConfig.js';

dotenv.config({ path: fileURLToPath(new URL('./.env', import.meta.url)) });

initializeFirebaseAdmin();
const auth = getAuth(), db = getFirestore(), app = express();
const allowedOrigins = (process.env.FRONTEND_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
if (!allowedOrigins.length) throw new Error('FRONTEND_ORIGINS must contain the deployed frontend origin.');
app.disable('x-powered-by'); app.set('trust proxy', 1); app.use(helmet());
app.use(cors({ origin(origin, done) { if (!origin || allowedOrigins.includes(origin)) return done(null, true); return done(new Error('Origin not allowed')); }, credentials: false }));
app.use(express.json({ limit: '32kb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api/register', rateLimit({ windowMs: 15 * 60_000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false }));
const emailSchema = z.string().email().max(254), text = z.string().trim().max(2000);
const allowedCollections = new Set(['users', 'appointments', 'availability', 'leaves', 'consultations', 'reviews', 'specializations']);
const identityArgs = { verifyToken: token => auth.verifyIdToken(token), getFirebaseUser: uid => auth.getUser(uid), loadProfile: async uid => { const snap = await db.collection('users').doc(uid).get(); return snap.exists ? snap.data() : null; } };
const requireIdentity = createIdentityMiddleware({ ...identityArgs, requireProfile: false });
const requireUser = createIdentityMiddleware(identityArgs);
const roles = roleGuard;
const refFor = (collection, id) => db.collection(collection).doc(id);
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/admin/accounts', requireUser, roles('admin'), async (_req, res) => {
  const snap = await db.collection('users').where('role', 'in', ['admin', 'doctor']).get();
  res.json(snap.docs.map(item => ({ id: item.id, name: item.data().name || '', email: item.data().email || '', role: item.data().role, active: item.data().active !== false })));
});
app.get('/api/doctor/appointments', requireUser, roles('doctor'), async (req, res) => {
  const snap = await db.collection('appointments').get();
  res.json(snap.docs.map(item => ({ id: item.id, ...item.data() })).filter(item => item.doctorUid === req.actor.uid || item.doctor === req.actor.name));
});
app.get('/api/patient/records', requireUser, roles('patient'), async (req, res) => {
  const snap = await db.collection('appointments').where('patientUid', '==', req.actor.uid).get();
  res.json(snap.docs.map(item => ({ id: item.id, ...item.data() })));
});
app.post('/api/register', requireIdentity, async (req, res) => {
  const parsed = parsePublicRegistration(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid full name.' });
  const ref = refFor('users', req.identity.uid), current = await ref.get();
  if (current.exists) return res.json({ id: req.identity.uid, ...current.data() });
  await ref.create({ name: parsed.data.name, email: req.identity.email, role: 'patient', active: true, createdAt: FieldValue.serverTimestamp() });
  res.status(201).json({ id: req.identity.uid, name: parsed.data.name, email: req.identity.email, role: 'patient', active: true });
});
app.get('/api/me', requireUser, (req, res) => res.json({ id: req.actor.uid, ...req.actor }));
app.get('/api/data/:collection', requireUser, async (req, res) => {
  const { collection } = req.params, actor = req.actor;
  if (!allowedCollections.has(collection)) return res.status(404).json({ error: 'Resource not found.' });
  let snap;
  if (collection === 'users') {
    if (actor.role === 'admin') snap = await db.collection('users').get();
    else if (actor.role === 'patient') snap = await db.collection('users').where('role', '==', 'doctor').get();
    else snap = await db.collection('users').doc(actor.uid).get().then(x => ({ docs: x.exists ? [x] : [] }));
  } else snap = await db.collection(collection).get();
  let docs = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(row => canAccessRecord(collection, row, actor));
  if (collection === 'consultations' && actor.role === 'patient') {
    const ownedAppointments = await db.collection('appointments').where('patientUid', '==', actor.uid).get();
    const ownedIds = new Set(ownedAppointments.docs.map(item => item.id));
    docs = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(row => row.appointmentId ? ownedIds.has(row.appointmentId) : row.patientUid === actor.uid);
  }
  const allowedFilters = new Set(['role', 'patientUid', 'doctorUid', 'doctor', 'date', 'time', 'status', 'weekday', 'active']);
  for (const [field, value] of Object.entries(req.query)) {
    if (!allowedFilters.has(field) || typeof value !== 'string') return res.status(400).json({ error: 'Invalid search filter.' });
    if (field === 'patientUid' && actor.role === 'patient' && value !== actor.uid) return res.status(403).json({ error: 'You can view only your own records.' });
    docs = docs.filter(row => String(row[field] ?? '') === value);
  }
  if (collection === 'users' && actor.role === 'patient') docs = docs.map(({ id, name, role, specialty, fee, rating, photoURL, active }) => ({ id, name, role, specialty, fee, rating, photoURL, active }));
  if (collection === 'reviews' && actor.role === 'patient') docs = docs.map(({ id, doctor, rating, comment, createdAt, patientUid }) => ({ id, doctor, rating, comment, createdAt, ...(req.query.patientUid === actor.uid ? { patientUid } : {}) }));
  res.json(docs);
});
app.get('/api/data/:collection/:id', requireUser, async (req, res) => {
  const { collection, id } = req.params;
  if (!allowedCollections.has(collection)) return res.status(404).json({ error: 'Resource not found.' });
  const snap = await refFor(collection, id).get();
  if (!snap.exists) return res.status(404).json({ error: 'Record not found.' });
  const row = { id: snap.id, ...snap.data() };
  if (!canAccessRecord(collection, row, req.actor)) return res.status(403).json({ error: 'You do not have permission to view this record.' });
  res.json(row);
});
app.post('/api/data/:collection', requireUser, async (req, res) => {
  const { collection } = req.params, actor = req.actor, data = req.body;
  if (!allowedCollections.has(collection) || !data || typeof data !== 'object' || Array.isArray(data)) return res.status(400).json({ error: 'Invalid record.' });
  if (collection === 'users') {
    if (actor.role !== 'admin') return res.status(403).json({ error: 'Only an admin can create staff profiles.' });
    const role = data.role;
    if (!['doctor', 'patient'].includes(role) || !emailSchema.safeParse(data.email).success || typeof data.name !== 'string' || data.name.trim().length < 2) return res.status(400).json({ error: 'Provide a valid name, email and staff role.' });
    if (role !== 'doctor') return res.status(400).json({ error: 'Admins can create doctor profiles only.' });
    const user = await auth.createUser({ email: data.email, displayName: data.name.trim(), disabled: false });
    const row = { name: data.name.trim(), email: data.email, role: 'doctor', specialty: text.parse(data.specialty || ''), fee: Number(data.fee) || 0, active: true, createdAt: FieldValue.serverTimestamp() };
    await refFor('users', user.uid).set(row);
    const setupLink = await auth.generatePasswordResetLink(data.email);
    return res.status(201).json({ id: user.uid, ...row, setupLink });
  }
  if (collection === 'appointments') {
    if (actor.role !== 'patient' || data.patientUid !== actor.uid) return res.status(403).json({ error: 'Patients may create appointments only for themselves.' });
    const parsed = z.object({ patientUid: z.string(), patientName: text, doctor: z.string().trim().min(2).max(100), specialty: text.optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/), reason: z.string().trim().min(1).max(500), status: z.literal('Booked'), allergies: text.optional() }).safeParse(data);
    if (!parsed.success) return res.status(400).json({ error: 'Check the appointment details and try again.' });
    const doctorCandidates = await db.collection('users').where('role', '==', 'doctor').where('name', '==', parsed.data.doctor).get();
    const doctor = doctorCandidates.docs.find(item => item.data().active !== false);
    if (!doctor) return res.status(400).json({ error: 'That doctor is not available in the clinic directory.' });
    const allAppointments = await db.collection('appointments').where('date', '==', parsed.data.date).where('time', '==', parsed.data.time).where('status', '==', 'Booked').get();
    if (allAppointments.docs.some(item => item.data().doctorUid === doctor.id || item.data().doctor === parsed.data.doctor)) return res.status(409).json({ error: 'That appointment slot has just been booked. Choose another time.' });
    const patientProfile = await refFor('users', actor.uid).get();
    const row = { ...parsed.data, patientName: patientProfile.data().name || actor.email, allergies: patientProfile.data().allergies || '', doctorUid: doctor.id, createdAt: FieldValue.serverTimestamp() };
    const ref = await db.collection(collection).add(row); return res.status(201).json({ id: ref.id, ...row });
  }
  if (collection === 'consultations') {
    if (actor.role !== 'doctor' || data.doctorUid !== actor.uid) return res.status(403).json({ error: 'Only the assigned doctor can record a consultation.' });
    const appointmentRef = refFor('appointments', String(data.appointmentId || ''));
    const appointment = await appointmentRef.get();
    if (!appointment.exists || (appointment.data().doctorUid !== actor.uid && appointment.data().doctor !== actor.name)) return res.status(403).json({ error: 'Appointment is not assigned to this doctor.' });
    const valid = z.object({ appointmentId: z.string().min(1), doctorUid: z.string().min(1), diagnosis: z.string().trim().min(1).max(300), notes: text.optional(), prescription: text.optional() }).safeParse(data);
    if (!valid.success) return res.status(400).json({ error: 'Check the consultation details and try again.' });
    const earlier = await db.collection('consultations').where('appointmentId', '==', appointmentRef.id).where('doctorUid', '==', actor.uid).limit(1).get();
    if (!earlier.empty) return res.status(200).json({ id: earlier.docs[0].id, ...earlier.docs[0].data(), alreadyRecorded: true });
    const consultationRef = refFor('consultations', appointmentRef.id);
    const result = await db.runTransaction(async transaction => {
      const [appointmentSnapshot, consultationSnapshot] = await transaction.getAll(appointmentRef, consultationRef);
      if (!appointmentSnapshot.exists || (appointmentSnapshot.data().doctorUid !== actor.uid && appointmentSnapshot.data().doctor !== actor.name)) throw Object.assign(new Error('Appointment is not assigned to this doctor.'), { status: 403 });
      if (consultationSnapshot.exists) return { id: consultationSnapshot.id, ...consultationSnapshot.data(), alreadyRecorded: true };
      const row = { ...valid.data, patientUid: appointmentSnapshot.data().patientUid, patientName: appointmentSnapshot.data().patientName || '', doctorName: actor.name, date: appointmentSnapshot.data().date, createdAt: FieldValue.serverTimestamp() };
      transaction.create(consultationRef, row);
      transaction.update(appointmentRef, { status: 'Completed', updatedAt: FieldValue.serverTimestamp() });
      return { id: consultationRef.id, ...row, alreadyRecorded: false };
    });
    return res.status(result.alreadyRecorded ? 200 : 201).json(result);
  } else if (collection === 'reviews') {
    if (actor.role !== 'patient' || data.patientUid !== actor.uid) return res.status(403).json({ error: 'Patients may review only their own visit.' });
    const appointment = await refFor('appointments', String(data.appointmentId || '')).get();
    if (!appointment.exists || appointment.data().patientUid !== actor.uid || appointment.data().status !== 'Completed') return res.status(403).json({ error: 'Only a completed appointment can be reviewed.' });
    if (!z.number().int().min(1).max(5).safeParse(Number(data.rating)).success) return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
    const doctor = await db.collection('users').where('role', '==', 'doctor').where('name', '==', String(data.doctor || '')).limit(1).get();
    if (doctor.empty) return res.status(400).json({ error: 'That doctor is not in the clinic directory.' });
    data.doctorUid = doctor.docs[0].id;
  } else if (collection === 'availability' || collection === 'leaves') {
    if (actor.role !== 'doctor' || data.doctorUid !== actor.uid) return res.status(403).json({ error: 'Doctors may manage only their own schedule.' });
    if (collection === 'availability') {
      const weekday = Number(data.weekday), validTime = value => typeof value === 'string' && /^\d{2}:\d{2}$/.test(value) && Number(value.slice(0, 2)) < 24 && Number(value.slice(3)) < 60;
      if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || !validTime(data.startTime) || !validTime(data.endTime) || data.startTime >= data.endTime) return res.status(400).json({ error: 'Choose a valid weekday and an end time later than the start time.' });
      const existing = await db.collection('availability').where('doctorUid', '==', actor.uid).get();
      if (existing.docs.some(item => String(item.data().weekday) === String(weekday) && item.data().startTime === data.startTime && item.data().endTime === data.endTime)) return res.status(409).json({ error: 'Those weekly hours are already saved.' });
      data.weekday = String(weekday);
    } else if (typeof data.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) || typeof data.reason !== 'string' || data.reason.trim().length < 1 || data.reason.length > 300) return res.status(400).json({ error: 'Enter a valid leave date and reason.' });
  } else if (collection === 'specializations') {
    if (actor.role !== 'admin') return res.status(403).json({ error: 'Only an admin can manage specializations.' });
  } else return res.status(403).json({ error: 'This resource cannot be created here.' });
  const row = { ...data, createdAt: data.createdAt || FieldValue.serverTimestamp() }, ref = await db.collection(collection).add(row);
  res.status(201).json({ id: ref.id, ...row });
});
app.patch('/api/data/:collection/:id', requireUser, async (req, res) => {
  const { collection, id } = req.params, actor = req.actor, ref = refFor(collection, id), snap = await ref.get();
  if (!allowedCollections.has(collection) || !snap.exists) return res.status(404).json({ error: 'Record not found.' });
  const current = { id, ...snap.data() }, update = req.body;
  if (!update || typeof update !== 'object' || Array.isArray(update) || 'role' in update || 'active' in update || 'uid' in update || 'patientUid' in update || 'doctorUid' in update) return res.status(400).json({ error: 'Invalid profile or record update.' });
  if (collection === 'users') {
    if (actor.role !== 'admin' && id !== actor.uid) return res.status(403).json({ error: 'You may update only your own profile.' });
    const allowed = actor.role === 'admin' ? ['name', 'specialty', 'fee', 'photoURL'] : ['name', 'allergies'];
    if (Object.keys(update).some(key => !allowed.includes(key))) return res.status(400).json({ error: 'That profile field cannot be changed.' });
  } else if (!canAccessRecord(collection, current, actor)) return res.status(403).json({ error: 'You do not have permission to update this record.' });
  if (collection === 'appointments') {
    if (actor.role === 'patient' && (Object.keys(update).some(k => !['status', 'date', 'time'].includes(k)) || (update.status && update.status !== 'Cancelled'))) return res.status(403).json({ error: 'Patients may reschedule or cancel their own appointments.' });
    if (actor.role === 'doctor' && (Object.keys(update).some(k => k !== 'status') || !['Completed', 'Cancelled', 'No-show'].includes(update.status))) return res.status(403).json({ error: 'Doctors may update appointment status only.' });
    if (update.date && !/^\d{4}-\d{2}-\d{2}$/.test(update.date) || update.time && !/^\d{2}:\d{2}$/.test(update.time)) return res.status(400).json({ error: 'Date or time is invalid.' });
    if (update.date || update.time) {
      const date = update.date || current.date, time = update.time || current.time;
      const slots = await db.collection('appointments').where('date', '==', date).where('time', '==', time).where('status', '==', 'Booked').get();
      if (slots.docs.some(item => item.id !== id && (item.data().doctorUid === current.doctorUid || item.data().doctor === current.doctor))) return res.status(409).json({ error: 'That appointment slot is no longer available. Choose another time.' });
    }
  } else if (collection !== 'users' && collection !== 'specializations') return res.status(403).json({ error: 'This record cannot be changed here.' });
  await ref.update({ ...update, updatedAt: FieldValue.serverTimestamp() }); res.json({ id, ...current, ...update });
});
app.delete('/api/data/:collection/:id', requireUser, roles('admin'), async (req, res) => {
  if (!['specializations'].includes(req.params.collection)) return res.status(403).json({ error: 'This record cannot be deleted.' });
  await refFor(req.params.collection, req.params.id).delete(); res.status(204).end();
});
app.use((error, _req, res, _next) => { console.error('API request failed:', error?.code || error?.name || 'Error'); res.status(500).json({ error: 'The request could not be completed. Try again.' }); });
// Vercel imports this app as a serverless function. Locally it can still run as
// the standalone Express server used by the Vite development proxy.
if (!process.env.VERCEL) app.listen(Number(process.env.PORT || 8787), () => console.log(`MediCare API listening on ${process.env.PORT || 8787}`));

export default app;
