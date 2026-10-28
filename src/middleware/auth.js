function requireLogin(req, res, next) {
  if (req.session.user) return next();
  req.session.returnTo = req.originalUrl;
  req.session.flash = { type: 'info', text: 'Log in to continue.' };
  return res.redirect('/login');
}

function requireAdmin(req, res, next) {
  if (!req.session.user) return requireLogin(req, res, next);
  if (req.session.user.role === 'Admin') return next();
  return res.status(403).render('error', { title: 'Admins only', message: 'This page is only for gallery staff with an admin account.' });
}

module.exports = { requireLogin, requireAdmin };
