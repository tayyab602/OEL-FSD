import { z } from 'zod';

export const publicProfileSchema = z.object({ name: z.string().trim().min(2).max(100) }).strict();
export function parsePublicRegistration(body) {
  // Deliberately select only name. An attacker-supplied role is never passed to validation or storage.
  return publicProfileSchema.safeParse({ name: body?.name });
}
export const roleGuard = (...allowed) => (req, res, next) => allowed.includes(req.actor?.role) ? next() : res.status(403).json({ error: 'You do not have permission to perform this action.' });
export function canAccessRecord(collection, record, actor) {
  if (!actor) return false;
  if (actor.role === 'admin') return true;
  if (collection === 'users') return record.id === actor.uid || (actor.role === 'patient' && record.role === 'doctor');
  if (collection === 'appointments') return (actor.role === 'patient' && record.patientUid === actor.uid) || (actor.role === 'doctor' && (record.doctorUid === actor.uid || record.doctor === actor.name));
  if (collection === 'consultations') return actor.role === 'patient' ? record.patientUid === actor.uid : actor.role === 'doctor' && record.doctorUid === actor.uid;
  if (collection === 'reviews') return actor.role === 'patient' || (actor.role === 'doctor' && record.doctorUid === actor.uid);
  if (collection === 'availability') return actor.role === 'patient' || (actor.role === 'doctor' && record.doctorUid === actor.uid);
  if (collection === 'leaves') return actor.role === 'doctor' && record.doctorUid === actor.uid;
  return collection === 'specializations' && ['patient', 'doctor'].includes(actor.role);
}
export function createIdentityMiddleware({ verifyToken, getFirebaseUser, loadProfile, requireProfile = true }) {
  return async (req, res, next) => {
    const header = req.get('authorization') || '';
    if (!header.startsWith('Bearer ')) return res.status(401).json({ error: 'Sign in to continue.' });
    try {
      const decoded = await verifyToken(header.slice(7));
      const firebaseUser = await getFirebaseUser(decoded.uid);
      if (firebaseUser.disabled) return res.status(403).json({ error: 'This account is deactivated.' });
      const profile = await loadProfile(decoded.uid);
      if (!profile && requireProfile) return res.status(404).json({ error: 'Clinic profile is not set up.' });
      if (profile?.active === false) return res.status(403).json({ error: 'This account is deactivated.' });
      if (profile && !['patient', 'doctor', 'admin'].includes(profile.role)) return res.status(403).json({ error: 'Account role is not authorized.' });
      req.identity = { uid: decoded.uid, email: decoded.email || '' };
      if (profile) req.actor = { ...req.identity, ...profile };
      next();
    } catch { res.status(401).json({ error: 'Session is invalid or expired. Sign in again.' }); }
  };
}
