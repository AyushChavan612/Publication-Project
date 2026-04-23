/**
 * server.js — Application entry point
 *
 * Sets up Express with session, flash, EJS, static files,
 * connects to MongoDB, and mounts all route modules.
 */
const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const crypto = require('crypto');
const path = require('path');

require('dotenv').config();

// ── Config ───────────────────────────────────────────────────
require('./config/firebase');                       // initialises Firebase on import
const { connectMongo } = require('./config/mongodb');

// ── Routes ───────────────────────────────────────────────────
const authRoutes       = require('./routes/authRoutes');
const studentRoutes    = require('./routes/studentRoutes');
const evaluationRoutes = require('./routes/evaluationRoutes');

// ── Express app ──────────────────────────────────────────────
const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use('/static', express.static(path.join(__dirname, 'static')));

// Session
const SECRET = process.env.SECRET_KEY || crypto.randomBytes(16).toString('hex');
app.use(session({
  secret: SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 },
}));

// Flash messages
app.use(flash());

// Expose flash + session helpers to every EJS template
app.use((req, res, next) => {
  res.locals.messages     = req.flash();
  res.locals.session      = req.session;
  res.locals.teacher_name = req.session.teacher_name || 'Teacher';
  next();
});

// ── Landing page ─────────────────────────────────────────────
app.get('/', (req, res) => {
  if (req.session.teacher_id) return res.redirect('/dashboard');
  res.render('index');
});

// ── Mount routers ────────────────────────────────────────────
app.use('/', authRoutes);
app.use('/', studentRoutes);
app.use('/', evaluationRoutes);

// ── Start server ─────────────────────────────────────────────
const PORT = parseInt(process.env.PORT || '5000', 10);

connectMongo()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀  Server running on http://localhost:${PORT}`);
    });
  })
  .catch(err => {
    console.error('Failed to connect to MongoDB:', err);
    process.exit(1);
  });
