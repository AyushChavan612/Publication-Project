/**
 * config/firebase.js
 * Firebase Admin SDK initialization and Firestore client export.
 */
const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');

const BASE_DIR = path.resolve(__dirname, '..');
const FIREBASE_KEY = path.join(
  BASE_DIR,
  'automated-grading-system-8116e-firebase-adminsdk-fbsvc-8f3080d813.json'
);

if (!fs.existsSync(FIREBASE_KEY)) {
  throw new Error(
    'Firebase service-account JSON not found in project root. ' +
    'Download it from Firebase Console → Project Settings → Service Accounts.'
  );
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(require(FIREBASE_KEY)),
  });
}

const db = admin.firestore();

module.exports = { admin, db };
