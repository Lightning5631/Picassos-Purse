/*
 * controllers/adminCatalogController.js: the admin "Sessions and lots" tab:
 * create sessions, add artworks, list lots, withdraw lots. (All routes are admin-only.)
 */
const catalog = require('../models/catalogModel');
const listings = require('../models/listingModel');
const { nowSql, addDays, fromDateTimeInput, toDateTimeInput } = require('../lib/format');

// Builds the whole page. `form` holds values to put back in the inputs after an error;
// `status` is the HTTP status code (400 = "bad request" when showing an error).
async function render(req, res, { form = {}, status = 200 } = {}) {
  const now = nowSql();
  // Fill the dropdowns and the session list
  const [sessions, artists, sellers, artworks] = await Promise.all([
    catalog.getSessionsAcceptingLots(now),
    catalog.getArtists(),
    catalog.getActiveSellers(),
    catalog.getAvailableArtworks(),
  ]);
  // Load the active lots of all those sessions in one query: "Session_ID IN (?, ?, ?)" with one ? per session
  const lots = sessions.length
    ? await listings.findLots(
        `l.Status = 'Active' AND l.Session_ID IN (${sessions.map(() => '?').join(', ')})`,
        sessions.map((s) => s.Session_ID),
        's.Start_Time, l.Listing_ID'
      )
    : [];
  // Attach each session's lots to it for the table under each session
  for (const s of sessions) s.lots = lots.filter((l) => l.Session_ID === s.Session_ID);

  // Sensible defaults for a new session: starts tomorrow 10 AM, runs three days
  const tomorrow = addDays(now, 1).slice(0, 10);
  const defaults = {
    start: `${tomorrow}T10:00`,
    end: toDateTimeInput(addDays(`${tomorrow} 20:00:00`, 2)),
  };
  // { ...defaults, ...form }: typed values (after an error) win over the defaults
  res.status(status).render('admin-catalog', { title: 'Sessions and lots', sessions, artists, sellers, artworks, form: { ...defaults, ...form }, now });
}

// GET /admin/catalog
const show = (req, res) => render(req, res);

// Runs an action; on a validation error shows the page again with the typed values kept.
// On success: save a green message and redirect (so refreshing the page doesn't submit the form twice).
async function attempt(req, res, action, successText) {
  try {
    const result = await action();
    req.session.flash = { type: 'success', text: successText(result) };
    res.redirect('/admin/catalog');
  } catch (err) {
    if (!(err instanceof catalog.CatalogError)) throw err;     // real errors -> error page
    res.locals.flash = { type: 'error', text: err.message };   // shown right away on this render
    await render(req, res, { form: req.body, status: 400 });
  }
}

// POST /admin/sessions
function createSession(req, res) {
  return attempt(
    req, res,
    () => catalog.createSession({
      name: req.body.name,
      start: fromDateTimeInput(req.body.start), // "2026-12-10T10:00" -> "2026-12-10 10:00:00"
      end: fromDateTimeInput(req.body.end),
      now: nowSql(),
    }),
    (id) => `Session ${id} created. Add lots to it below.`
  );
}

// POST /admin/artworks  (form fields artistId, title, genre, year, medium pass straight through)
function createArtwork(req, res) {
  return attempt(
    req, res,
    () => catalog.createArtwork({ ...req.body, currentYear: new Date().getFullYear() }),
    (id) => `Artwork ${id} added. You can now list it in a session.`
  );
}

// POST /admin/lots  (form fields sessionId, artworkId, sellerId, startingBid, reservePrice)
function createLot(req, res) {
  return attempt(
    req, res,
    () => catalog.createLot({ ...req.body, now: nowSql() }),
    (r) => `"${r.title}" is listed as lot ${r.listingId}.`
  );
}

// POST /admin/lots/:id/withdraw
function withdrawLot(req, res) {
  return attempt(req, res, () => catalog.withdrawLot(Number(req.params.id)), (title) => `"${title}" was withdrawn.`);
}

module.exports = { show, createSession, createArtwork, createLot, withdrawLot };
