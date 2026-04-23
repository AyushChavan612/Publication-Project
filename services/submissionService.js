/**
 * services/submissionService.js
 * Firestore CRUD for the "submissions" collection.
 */
const { db } = require('../config/firebase');

const COLLECTION = 'submissions';

async function list(teacherId) {
  const snapshot = await db.collection(COLLECTION)
    .where('teacher_id', '==', teacherId)
    .orderBy('upload_date', 'desc')
    .get();

  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function getById(submissionId) {
  const snap = await db.collection(COLLECTION).doc(submissionId).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...snap.data() };
}

async function createDoc(data) {
  const docRef = db.collection(COLLECTION).doc();
  await docRef.set(data);
  return docRef.id;
}

async function update(submissionId, updates) {
  await db.collection(COLLECTION).doc(submissionId).update(updates);
}

async function remove(submissionId) {
  await db.collection(COLLECTION).doc(submissionId).delete();
}

module.exports = { list, getById, createDoc, update, remove };
