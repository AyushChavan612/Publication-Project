/**
 * middleware/auth.js
 * Authentication middleware for protected routes.
 */

function loginRequired(req, res, next) {
  if (!req.session.teacher_id) {
    req.flash('danger', 'Please login first');
    return res.redirect('/login');
  }
  next();
}

module.exports = { loginRequired };
