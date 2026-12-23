import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
function serviceAccount() {
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  const accountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
  try {
    const value = json ? JSON.parse(json) : accountPath ? JSON.parse(readFileSync(path.resolve(serverDirectory, accountPath), 'utf8')) : null;
    return value ? cert(value) : applicationDefault();
  } catch {
    throw new Error('Firebase Admin credentials are missing or invalid. Set FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_PATH in server/.env.');
  }
}
export function initializeFirebaseAdmin() {
  if (!getApps().length) initializeApp({ credential: serviceAccount(), projectId: process.env.FIREBASE_PROJECT_ID });
}
