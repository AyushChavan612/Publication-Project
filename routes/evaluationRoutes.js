/**
 * routes/evaluationRoutes.js
 * Handles: GET|POST /evaluate/:student_id,
 *          GET|POST /evaluation_result/:student_id,
 *          GET /download_report/:student_id
 */
const express = require('express');
const router = express.Router();

const { loginRequired } = require('../middleware/auth');
const submissionService = require('../services/submissionService');
const gridfs = require('../services/gridfsService');
const { OCR_Gemini_Model } = require('../utils/ocr');
const { GradeWithKeywords, GradewithNoKeywords, GradeUsingLLM } = require('../utils/grader');
const { formatDatetime, formatTimestamp, parseCSVLine } = require('../utils/helpers');

// ─── GET /evaluate/:student_id ───────────────────────────────
router.get('/evaluate/:student_id', loginRequired, async (req, res) => {
  const student = await submissionService.getById(req.params.student_id);
  if (!student) {
    req.flash('danger', 'Student not found');
    return res.redirect('/dashboard');
  }

  let extractedAnswers = [];
  try {
    const gfile = await gridfs.download(student.file_id);
    extractedAnswers = await OCR_Gemini_Model(gfile.buffer, student.filename, false);
  } catch (e) {
    req.flash('warning', `Error extracting answers: ${e.message}`);
  }

  res.render('evaluate', { student, extracted_answers: extractedAnswers });
});

// ─── POST /evaluate/:student_id ──────────────────────────────
router.post('/evaluate/:student_id', loginRequired, async (req, res) => {
  const student = await submissionService.getById(req.params.student_id);
  if (!student) {
    req.flash('danger', 'Student not found');
    return res.redirect('/dashboard');
  }

  const modelAnswers = (req.body.model_answers || '').trim().split('---');
  const keywordsRaw = (req.body.keywords || '').trim();
  const keywords = keywordsRaw ? keywordsRaw.split('\n') : [];
  const applyOcr = req.body.ocr_correction !== undefined;

  // 1) OCR extraction
  const gfile = await gridfs.download(student.file_id);
  const extractedAnswers = await OCR_Gemini_Model(gfile.buffer, student.filename, applyOcr);

  // 2) Grade each answer
  let totalScore = 0;
  const reportData = [];

  for (let i = 0; i < extractedAnswers.length; i++) {
    const studentAns = extractedAnswers[i];
    const modelAns = i < modelAnswers.length ? modelAnswers[i] : '';
    const keyLine = i < keywords.length ? keywords[i] : '';
    const method = req.body[`method_${i}`] || 'LLM';

    let score, methodName;

    if (method === 'LLM') {
      score = await GradeUsingLLM(studentAns, modelAns);
      methodName = 'LLM (AI-based)';
    } else if (method === 'Keywords' && keyLine) {
      score = await GradeWithKeywords(studentAns, modelAns, keyLine);
      methodName = 'Keywords';
    } else {
      score = await GradewithNoKeywords(studentAns, modelAns);
      methodName = 'Only Similarity';
    }

    totalScore += parseFloat(score);
    reportData.push({
      Page: i + 1,
      'Extracted Answer': studentAns,
      'Model Answer': modelAns,
      Keywords: keyLine,
      Method: methodName,
      Score: Math.round(parseFloat(score) * 100) / 100,
    });
  }

  // 3) Generate CSV report & upload to GridFS
  const csvHeader = 'Page,Extracted Answer,Model Answer,Keywords,Method,Score\n';
  const csvRows = reportData.map(row =>
    [
      row.Page,
      `"${(row['Extracted Answer'] || '').replace(/"/g, '""')}"`,
      `"${(row['Model Answer'] || '').replace(/"/g, '""')}"`,
      `"${(row.Keywords || '').replace(/"/g, '""')}"`,
      `"${row.Method}"`,
      row.Score,
    ].join(',')
  ).join('\n');

  const reportFilename = `report_${req.params.student_id}_${formatTimestamp()}.csv`;
  const reportFileId = await gridfs.upload(
    Buffer.from(csvHeader + csvRows, 'utf-8'),
    reportFilename,
    'text/csv'
  );

  // 4) Update submission in Firestore
  const updates = {
    evaluated: true,
    total_score: Math.round(totalScore * 100) / 100,
    max_score: extractedAnswers.length * 10,
    report_file_id: reportFileId,
    report_filename: reportFilename,
    evaluation_date: formatDatetime(),
  };
  await submissionService.update(req.params.student_id, updates);

  res.render('evaluation_result', {
    student: { ...student, ...updates },
    report_data: reportData,
    show_dashboard_button: true,
  });
});

// ─── GET /evaluation_result/:student_id ──────────────────────
router.get('/evaluation_result/:student_id', loginRequired, async (req, res) => {
  const student = await submissionService.getById(req.params.student_id);
  if (!student || !student.evaluated) {
    req.flash('danger', 'No evaluation found for this student');
    return res.redirect('/dashboard');
  }

  let reportData = [];
  try {
    const gfile = await gridfs.download(student.report_file_id);
    const lines = gfile.buffer.toString('utf-8').trim().split('\n');
    if (lines.length > 1) {
      const headers = parseCSVLine(lines[0]);
      for (let i = 1; i < lines.length; i++) {
        const values = parseCSVLine(lines[i]);
        const row = {};
        headers.forEach((h, idx) => { row[h] = values[idx] || ''; });
        if (row.Score) row.Score = parseFloat(row.Score);
        reportData.push(row);
      }
    }
  } catch (_) {
    reportData = [];
  }

  res.render('evaluation_result', {
    student,
    report_data: reportData,
    show_dashboard_button: true,
  });
});

// ─── POST /evaluation_result/:student_id ─────────────────────
router.post('/evaluation_result/:student_id', loginRequired, async (req, res) => {
  const student = await submissionService.getById(req.params.student_id);
  if (!student || !student.evaluated) {
    req.flash('danger', 'No evaluation found for this student');
    return res.redirect('/dashboard');
  }

  const action = req.body.action;

  if (action === 'regenerate_report') {
    req.flash('success', 'Report regenerated successfully');
  } else if (action === 'update_score') {
    let newScore = parseFloat(req.body.new_score || '0');
    if (isNaN(newScore)) newScore = 0;
    await submissionService.update(req.params.student_id, { total_score: newScore });
    req.flash('success', 'Score updated successfully');
  }

  res.redirect(`/evaluation_result/${req.params.student_id}`);
});

// ─── GET /download_report/:student_id ────────────────────────
router.get('/download_report/:student_id', loginRequired, async (req, res) => {
  const student = await submissionService.getById(req.params.student_id);
  if (!student || !student.report_file_id) {
    req.flash('danger', 'Report not found');
    return res.redirect('/dashboard');
  }

  try {
    const gfile = await gridfs.download(student.report_file_id);
    const downloadName = `evaluation_report_${student.name}_${student.roll_number}.csv`;
    res.set('Content-Type', 'text/csv');
    res.set('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.send(gfile.buffer);
  } catch (_) {
    req.flash('danger', 'Report download failed');
    res.redirect('/dashboard');
  }
});

module.exports = router;
