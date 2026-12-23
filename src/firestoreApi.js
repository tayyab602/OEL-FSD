import { getAuth } from 'firebase/auth';

const apiBase = import.meta.env.VITE_API_URL || '';
const ref = (type, path, constraints = []) => ({ type, path, constraints });
export const getFirestore = () => ({});
export const collection = (_db, name) => ref('collection', name);
export const doc = (_db, collectionName, id) => ref('doc', `${collectionName}/${id}`);
export const where = (field, op, value) => ({ field, op, value });
export const orderBy = (field, direction = 'asc') => ({ field, direction });
export const query = (collectionRef, ...constraints) => ({ ...collectionRef, constraints });
export const serverTimestamp = () => new Date().toISOString();

async function request(method, path, body) {
  const user = getAuth().currentUser;
  if (!user) throw new Error('Sign in to continue.');
  const token = await user.getIdToken();
  let response;
  try { response = await fetch(`${apiBase}/api${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
  catch { throw new Error('The clinic server could not be reached. Try again.'); }
  if (!response.ok) { let message = 'The request could not be completed. Try again.'; try { message = (await response.json()).error || message; } catch { /* Keep the safe fallback. */ } const error = new Error(message); error.code = response.status === 401 ? 'unauthenticated' : response.status === 403 ? 'permission-denied' : 'request-failed'; throw error; }
  if (response.status === 204) return null;
  return response.json();
}
const collectionName = target => target.path.split('/')[0];
function applyConstraints(rows, constraints = []) { for (const c of constraints) { if (c.field && c.op === '==') rows = rows.filter(row => row[c.field] === c.value); if (c.field && c.op === 'in') rows = rows.filter(row => c.value.includes(row[c.field])); if (c.direction) rows = [...rows].sort((a, b) => String(a[c.field] ?? '').localeCompare(String(b[c.field] ?? '')) * (c.direction === 'desc' ? -1 : 1)); } return rows; }
const snapshot = rows => { const docs = rows.map(row => ({ id: row.id, data: () => ({ ...row }), exists: () => true })); return { docs, empty: docs.length === 0, size: docs.length, forEach: fn => docs.forEach(fn) }; };
async function read(target) { if (target.type === 'doc') { if (target.path === 'users/@me') return request('GET', '/me'); const [name, id] = target.path.split('/'); return request('GET', `/data/${encodeURIComponent(name)}/${encodeURIComponent(id)}`); } const params = new URLSearchParams(); for (const c of target.constraints || []) if (c.field && c.op === '==') params.set(c.field, String(c.value)); const search = params.size ? `?${params}` : ''; return applyConstraints(await request('GET', `/data/${encodeURIComponent(collectionName(target))}${search}`), target.constraints); }
export async function getDocs(target) { return snapshot(await read(target)); }
export async function getDoc(target) { const row = await read(target); return { id: row.id, exists: () => !!row.id, data: () => row }; }
export function onSnapshot(target, onNext, onError = () => {}) { let active = true, busy = false; const poll = async () => { if (!active || busy) return; busy = true; try { const result = await read(target); if (active) onNext(target.type === 'collection' ? snapshot(result) : { id: result.id, exists: () => !!result.id, data: () => result }); } catch (error) { if (active) onError(error); } finally { busy = false; } }; poll(); const timer = setInterval(poll, 5000); return () => { active = false; clearInterval(timer); }; }
export async function addDoc(target, data) { return request('POST', `/data/${encodeURIComponent(collectionName(target))}`, data); }
export async function updateDoc(target, data) { const [name, id] = target.path.split('/'); return request('PATCH', `/data/${encodeURIComponent(name)}/${encodeURIComponent(id)}`, data); }
export async function setDoc(target, data, options = {}) { const [name, id] = target.path.split('/'); if (name === 'users' && id === getAuth().currentUser?.uid) return request('POST', '/register', { name: data.name }); if (options.merge) return updateDoc(target, data); throw new Error('This document cannot be created from the browser.'); }
export async function deleteDoc(target) { const [name, id] = target.path.split('/'); return request('DELETE', `/data/${encodeURIComponent(name)}/${encodeURIComponent(id)}`); }
