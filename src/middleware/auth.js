/*
 * middleware/auth.js: "gatekeepers" that run before a controller (see routes/index.js).
 * A middleware either calls next() to let the request continue, or answers the request itself.
 */

// Lets the request through only if someone is logged in
function requireLogin(req, res, next) {
  if (req.session.user) return next();                          // logged in: carry on to the controller
  req.session.returnTo = req.originalUrl;                       // remember where they were going...
  req.session.flash = { type: 'info', text: 'Log in to continue.' };
  return res.redirect('/login');                                // ...and send them to log in first
}

// Lets the request through only for Admin accounts (User_Role = 'Admin')
function requireAdmin(req, res, next) {
  if (!req.session.user) return requireLogin(req, res, next);   // not logged in at all: same as above
  if (req.session.user.role === 'Admin') return next();         // admin: carry on
  // Logged in but not an admin: 403 = "forbidden"
  return res.status(403).render('error', { title: 'Admins only', message: 'This page is only for gallery staff with an admin account.' });
}

module.exports = { requireLogin, requireAdmin };
