import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessRecord, createIdentityMiddleware, parsePublicRegistration, roleGuard } from './security.js';

function response() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}
test('registration drops an attacker-supplied admin role', () => {
  const result = parsePublicRegistration({ name: 'Test Patient', role: 'admin' });
  assert.equal(result.success, true);
  assert.deepEqual(result.data, { name: 'Test Patient' });
  assert.equal(result.data.role, undefined);
});
test('missing Firebase bearer token returns 401', async () => {
  const middleware = createIdentityMiddleware({ verifyToken() {}, getFirebaseUser() {}, loadProfile() {} });
  const res = response(); let advanced = false;
  await middleware({ get: () => '' }, res, () => { advanced = true; });
  assert.equal(res.statusCode, 401); assert.equal(advanced, false);
});
test('a patient token is rejected by admin and doctor role guards', () => {
  for (const role of ['admin', 'doctor']) {
    const res = response(); let advanced = false;
    roleGuard(role)({ actor: { uid: 'p1', role: 'patient' } }, res, () => { advanced = true; });
    assert.equal(res.statusCode, 403); assert.equal(advanced, false);
  }
});
test('patients cannot read another patient appointment or consultation', () => {
  const patient = { uid: 'patient-a', role: 'patient' };
  assert.equal(canAccessRecord('appointments', { patientUid: 'patient-b' }, patient), false);
  assert.equal(canAccessRecord('consultations', { patientUid: 'patient-b' }, patient), false);
  assert.equal(canAccessRecord('appointments', { patientUid: 'patient-a' }, patient), true);
});
