/*
 * controllers/adminController.js: the admin Overview tab.
 * Every route here is protected by requireAdmin (see routes/index.js).
 */
const sessions = require('../models/sessionModel');
const { nowSql } = require('../lib/format');

// GET /admin: sessions with open lots + money owed
async function dashboard(req, res) {
  const [toManage, finance] = await Promise.all([sessions.getSessionsToManage(), sessions.getFinanceSummary()]);
  res.render('admin', { title: 'Admin', toManage, finance, now: nowSql() });
}

// POST /admin/sessions/:id/close: settle a session by hand.
// endNow = 'yes' comes from the "End and settle" form (ends an open session early).
async function closeSession(req, res) {
  try {
    const r = await sessions.closeSession(Number(req.params.id), nowSql(), { endNow: req.body.endNow === 'yes' });
    req.session.flash = {
      type: 'success',
      text: `${r.name} is closed: ${r.sold} sold, ${r.unsold} unsold, ${r.invoices} invoice${r.invoices === 1 ? '' : 's'} created.`,
    };
  } catch (err) {
    if (!(err instanceof sessions.SessionError)) throw err; // real errors go to the error page
    req.session.flash = { type: 'error', text: err.message };
  }
  res.redirect('/admin');
}

module.exports = { dashboard, closeSession };
