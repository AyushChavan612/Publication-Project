/**
 * services/teacherService.js
 * Firestore CRUD for the "teachers" collection.
 */
const { db } = require('../config/firebase');

const COLLECTION = 'teachers';

async function getByEmail(email) {
  const snapshot = await db.collection(COLLECTION)
    .where('email', '==', email)
    .limit(1)
    .get();

  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  return { id: doc.id, ...doc.data() };
}

async function create(name, email, password) {
  const docRef = db.collection(COLLECTION).doc();
  await docRef.set({
    name,
    email,
    password, // plaintext for parity — consider hashing in production
    created_at: new Date().toISOString(),
  });
  return docRef.id;
}

module.exports = { getByEmail, create };
