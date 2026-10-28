/*
 * controllers/auctionController.js: the public auction pages.
 *
 * A controller function receives (req, res):
 *   req = the incoming request (URL params in req.params, form fields in req.body, login in req.session)
 *   res = the response; res.render('view', data) builds an EJS page, res.redirect(url) sends the browser elsewhere
 * Controllers don't write SQL; they ask the models for data and pick which view to show.
 */
const listings = require('../models/listingModel');
const bids = require('../models/bidModel');
const account = require('../models/accountModel');
const { nowSql, minNextBid, money } = require('../lib/format');

// GET /  (home page)
async function home(req, res) {
  const now = nowSql();
  // Run the three queries at the same time and wait for all of them
  const [open, upcoming, sold] = await Promise.all([
    listings.getOpenLots(now),       // lots you can bid on right now
    listings.getUpcomingLots(now),   // lots in sessions that haven't started
    listings.getRecentlySold(6),     // latest results
  ]);

  // Group open lots by session so each live session gets its own heading
  const sessions = [];
  for (const lot of open) {
    let s = sessions.find((x) => x.Session_ID === lot.Session_ID);  // already have this session?
    if (!s) {                                                       // no: start a new group
      s = { Session_ID: lot.Session_ID, Session_Name: lot.Session_Name, End_Time: lot.End_Time, lots: [], bids: 0 };
      sessions.push(s);
    }
    s.lots.push(lot);
    s.bids += Number(lot.Bid_Count);                                // running total of bids in the session
  }

  // Same grouping for upcoming sessions
  const upcomingSessions = [];
  for (const lot of upcoming) {
    let s = upcomingSessions.find((x) => x.Session_ID === lot.Session_ID);
    if (!s) {
      s = { Session_ID: lot.Session_ID, Session_Name: lot.Session_Name, Start_Time: lot.Start_Time, End_Time: lot.End_Time, lots: [] };
      upcomingSessions.push(s);
    }
    s.lots.push(lot);
  }

  // Build src/views/home.ejs with this data
  res.render('home', { title: 'Auctions', sessions, upcomingSessions, sold, now });
}

// GET /lots/:id  (one lot)
async function showLot(req, res) {
  const lot = await listings.getLot(req.params.id);
  if (!lot) return res.status(404).render('error', { title: 'Lot not found', message: 'There is no lot with that number.' });

  const now = nowSql();
  const history = await listings.getBids(lot.Listing_ID);  // bid history, highest first
  const user = req.session.user;                           // logged-in user or undefined
  // Open for bidding = Active and the session has started but not ended
  const isOpen = lot.Status === 'Active' && lot.Start_Time <= now && now < lot.End_Time;
  const watching = user ? await account.isWatching(user.id, lot.Listing_ID) : false;

  // Everything the lot page needs to decide what to show
  res.render('lot', {
    title: lot.Title,
    lot,
    history,
    now,
    isOpen,
    notYetOpen: lot.Status === 'Active' && now < lot.Start_Time,    // upcoming: show "Opens in"
    minBid: minNextBid(lot.High_Bid, lot.Starting_Bid),             // pre-fills the bid box
    leaderId: history.length ? history[0].Buyer_ID : null,          // who's winning right now
    watching,
  });
}

// POST /lots/:id/bids  (submit a bid; requireLogin already ran)
async function placeBid(req, res) {
  const user = req.session.user;
  const listingId = Number(req.params.id);
  try {
    // All the rules and the INSERT happen in the model (one locked transaction)
    const result = await bids.placeBid({ listingId, userId: user.id, amount: req.body.amount, now: nowSql() });
    req.session.flash = { type: 'success', text: `Bid placed: ${money(result.amount)}. You have the highest bid.` };
  } catch (err) {
    // A broken rule (BidError) becomes a red message; anything else is a real error -> error page
    if (!(err instanceof bids.BidError)) throw err;
    req.session.flash = { type: 'error', text: err.message };
  }
  // "Post/Redirect/Get": send the browser back to the lot page so refreshing doesn't re-submit the bid
  res.redirect(`/lots/${listingId}`);
}

// POST /lots/:id/watch  (add or remove from watchlist)
async function toggleWatch(req, res) {
  const listingId = Number(req.params.id);
  const lot = await listings.getLot(listingId);
  if (!lot) return res.redirect('/');  // unknown lot: just go home
  const watching = await account.toggleWatch(req.session.user.id, listingId, nowSql());
  req.session.flash = { type: 'success', text: watching ? 'Added to your watchlist.' : 'Removed from your watchlist.' };
  res.redirect(`/lots/${listingId}`);
}

module.exports = { home, showLot, placeBid, toggleWatch };
