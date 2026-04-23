/**
 * routes/authRoutes.js
 * Handles: GET|POST /login, GET|POST /signup, GET /logout
 */
const express = require('express');
const router = express.Router();

const teacherService = require('../services/teacherService');

// ─── GET /login ──────────────────────────────────────────────
router.get('/login', (req, res) => {
  res.render('login');
});

// ─── POST /login ─────────────────────────────────────────────
router.post('/login', async (req, res) => {
  const email = (req.body.email || '').trim();
  const password = (req.body.password || '').trim();

  const teacher = await teacherService.getByEmail(email);
  if (teacher && teacher.password === password) {
    req.session.teacher_id = teacher.id;
    req.session.teacher_name = teacher.name;
    req.flash('success', 'Login successful!');
    return res.redirect('/dashboard');
  }

  req.flash('danger', 'Invalid email or password');
  res.redirect('/login');
});

// ─── GET /signup ─────────────────────────────────────────────
router.get('/signup', (req, res) => {
  res.render('signup');
});

// ─── POST /signup ────────────────────────────────────────────
router.post('/signup', async (req, res) => {
  const name = (req.body.name || '').trim();
  const email = (req.body.email || '').trim();
  const password = (req.body.password || '').trim();

  const existing = await teacherService.getByEmail(email);
  if (existing) {
    req.flash('danger', 'Email already registered');
    return res.render('signup');
  }

  await teacherService.create(name, email, password);
  req.flash('success', 'Account created successfully! Please login.');
  res.redirect('/login');
});

// ─── GET /logout ─────────────────────────────────────────────
router.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

module.exports = router;
