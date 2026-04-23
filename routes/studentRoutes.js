/**
 * routes/studentRoutes.js
 * Handles: GET /dashboard, GET|POST /add_student, POST /delete/:student_id,
 *          GET /download/:file_id
 */
const express = require('express');
const multer = require('multer');
const router = express.Router();

const { loginRequired } = require('../middleware/auth');
const submissionService = require('../services/submissionService');
const gridfs = require('../services/gridfsService');
const { formatDatetime, formatTimestamp, secureFilename } = require('../utils/helpers');

const upload = multer({ storage: multer.memoryStorage() });

// ─── GET /dashboard ──────────────────────────────────────────
router.get('/dashboard', loginRequired, async (req, res) => {
  const students = await submissionService.list(req.session.teacher_id);
  res.render('dashboard', { students });
});

// ─── GET /add_student ────────────────────────────────────────
router.get('/add_student', loginRequired, (req, res) => {
  res.render('add_student');
});

// ─── POST /add_student ───────────────────────────────────────
router.post('/add_student', loginRequired, upload.single('answer_sheet'), async (req, res) => {
  const name = (req.body.name || '').trim();
  const rollNumber = (req.body.roll_number || '').trim();

  if (!req.file) {
    req.flash('danger', 'No file uploaded');
    return res.redirect('/add_student');
  }

  const ts = formatTimestamp();
  const safeName = secureFilename(req.file.originalname);
  const filename = `${ts}_${safeName}`;

  // Store file in GridFS
  const fileId = await gridfs.upload(req.file.buffer, filename, req.file.mimetype);

  // Store metadata in Firestore
  await submissionService.createDoc({
    name,
    roll_number: rollNumber,
    file_id: fileId,
    filename,
    uploaded_at: formatDatetime(),
    upload_date: new Date().toISOString(),
    teacher_id: req.session.teacher_id,
    evaluated: false,
  });

  req.flash('success', 'Student added successfully');
  res.redirect('/dashboard');
});

// ─── GET /download/:file_id ──────────────────────────────────
router.get('/download/:file_id', loginRequired, async (req, res) => {
  try {
    const gfile = await gridfs.download(req.params.file_id);
    res.set('Content-Disposition', `attachment; filename="${gfile.filename}"`);
    res.set('Content-Type', gfile.contentType);
    res.send(gfile.buffer);
  } catch (e) {
    req.flash('danger', 'File not found.');
    res.redirect('/dashboard');
  }
});

// ─── POST /delete/:student_id ────────────────────────────────
router.post('/delete/:student_id', loginRequired, async (req, res) => {
  const student = await submissionService.getById(req.params.student_id);
  if (!student) {
    req.flash('danger', 'Student not found.');
    return res.redirect('/dashboard');
  }

  try {
    if (student.file_id) await gridfs.remove(student.file_id);
    if (student.report_file_id) await gridfs.remove(student.report_file_id);
    await submissionService.remove(req.params.student_id);
    req.flash('success', 'Student deleted successfully.');
  } catch (e) {
    req.flash('danger', 'Error deleting student: ' + e.message);
  }

  res.redirect('/dashboard');
});

module.exports = router;
