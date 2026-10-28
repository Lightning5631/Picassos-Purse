const sessions = require('../models/sessionModel');
const { nowSql } = require('../lib/format');

async function dashboard(req, res) {
  const [toManage, finance] = await Promise.all([sessions.getSessionsToManage(), sessions.getFinanceSummary()]);
  res.render('admin', { title: 'Admin', toManage, finance, now: nowSql() });
}

async function closeSession(req, res) {
  try {
    const r = await sessions.closeSession(Number(req.params.id), nowSql(), { endNow: req.body.endNow === 'yes' });
    req.session.flash = {
      type: 'success',
      text: `${r.name} is closed: ${r.sold} sold, ${r.unsold} unsold, ${r.invoices} invoice${r.invoices === 1 ? '' : 's'} created.`,
    };
  } catch (err) {
    if (!(err instanceof sessions.SessionError)) throw err;
    req.session.flash = { type: 'error', text: err.message };
  }
  res.redirect('/admin');
}

module.exports = { dashboard, closeSession };
