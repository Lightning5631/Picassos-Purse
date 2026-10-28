// Admin: create sessions, add artworks, list lots, withdraw lots
const catalog = require('../models/catalogModel');
const listings = require('../models/listingModel');
const { nowSql, addDays, fromDateTimeInput, toDateTimeInput } = require('../lib/format');

async function render(req, res, { form = {}, status = 200 } = {}) {
  const now = nowSql();
  const [sessions, artists, sellers, artworks] = await Promise.all([
    catalog.getSessionsAcceptingLots(now),
    catalog.getArtists(),
    catalog.getActiveSellers(),
    catalog.getAvailableArtworks(),
  ]);
  const lots = sessions.length
    ? await listings.findLots(
        `l.Status = 'Active' AND l.Session_ID IN (${sessions.map(() => '?').join(', ')})`,
        sessions.map((s) => s.Session_ID),
        's.Start_Time, l.Listing_ID'
      )
    : [];
  for (const s of sessions) s.lots = lots.filter((l) => l.Session_ID === s.Session_ID);

  // Sensible defaults for a new session: starts tomorrow 10 AM, runs three days
  const tomorrow = addDays(now, 1).slice(0, 10);
  const defaults = {
    start: `${tomorrow}T10:00`,
    end: toDateTimeInput(addDays(`${tomorrow} 20:00:00`, 2)),
  };
  res.status(status).render('admin-catalog', { title: 'Sessions and lots', sessions, artists, sellers, artworks, form: { ...defaults, ...form }, now });
}

const show = (req, res) => render(req, res);

// Runs an action; on a validation error shows the page again with the typed values kept
async function attempt(req, res, action, successText) {
  try {
    const result = await action();
    req.session.flash = { type: 'success', text: successText(result) };
    res.redirect('/admin/catalog');
  } catch (err) {
    if (!(err instanceof catalog.CatalogError)) throw err;
    res.locals.flash = { type: 'error', text: err.message };
    await render(req, res, { form: req.body, status: 400 });
  }
}

function createSession(req, res) {
  return attempt(
    req, res,
    () => catalog.createSession({
      name: req.body.name,
      start: fromDateTimeInput(req.body.start),
      end: fromDateTimeInput(req.body.end),
      now: nowSql(),
    }),
    (id) => `Session ${id} created. Add lots to it below.`
  );
}

function createArtwork(req, res) {
  return attempt(
    req, res,
    () => catalog.createArtwork({ ...req.body, currentYear: new Date().getFullYear() }),
    (id) => `Artwork ${id} added. You can now list it in a session.`
  );
}

function createLot(req, res) {
  return attempt(
    req, res,
    () => catalog.createLot({ ...req.body, now: nowSql() }),
    (r) => `"${r.title}" is listed as lot ${r.listingId}.`
  );
}

function withdrawLot(req, res) {
  return attempt(req, res, () => catalog.withdrawLot(Number(req.params.id)), (title) => `"${title}" was withdrawn.`);
}

module.exports = { show, createSession, createArtwork, createLot, withdrawLot };
