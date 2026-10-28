const listings = require('../models/listingModel');
const bids = require('../models/bidModel');
const account = require('../models/accountModel');
const { nowSql, minNextBid, money } = require('../lib/format');

async function home(req, res) {
  const now = nowSql();
  const [open, upcoming, sold] = await Promise.all([
    listings.getOpenLots(now),
    listings.getUpcomingLots(now),
    listings.getRecentlySold(6),
  ]);

  // Group open lots by session so each live session gets its own heading
  const sessions = [];
  for (const lot of open) {
    let s = sessions.find((x) => x.Session_ID === lot.Session_ID);
    if (!s) {
      s = { Session_ID: lot.Session_ID, Session_Name: lot.Session_Name, End_Time: lot.End_Time, lots: [], bids: 0 };
      sessions.push(s);
    }
    s.lots.push(lot);
    s.bids += Number(lot.Bid_Count);
  }

  const upcomingSessions = [];
  for (const lot of upcoming) {
    let s = upcomingSessions.find((x) => x.Session_ID === lot.Session_ID);
    if (!s) {
      s = { Session_ID: lot.Session_ID, Session_Name: lot.Session_Name, Start_Time: lot.Start_Time, End_Time: lot.End_Time, lots: [] };
      upcomingSessions.push(s);
    }
    s.lots.push(lot);
  }

  res.render('home', { title: 'Auctions', sessions, upcomingSessions, sold, now });
}

async function showLot(req, res) {
  const lot = await listings.getLot(req.params.id);
  if (!lot) return res.status(404).render('error', { title: 'Lot not found', message: 'There is no lot with that number.' });

  const now = nowSql();
  const history = await listings.getBids(lot.Listing_ID);
  const user = req.session.user;
  const isOpen = lot.Status === 'Active' && lot.Start_Time <= now && now < lot.End_Time;
  const watching = user ? await account.isWatching(user.id, lot.Listing_ID) : false;

  res.render('lot', {
    title: lot.Title,
    lot,
    history,
    now,
    isOpen,
    notYetOpen: lot.Status === 'Active' && now < lot.Start_Time,
    minBid: minNextBid(lot.High_Bid, lot.Starting_Bid),
    leaderId: history.length ? history[0].Buyer_ID : null,
    watching,
  });
}

async function placeBid(req, res) {
  const user = req.session.user;
  const listingId = Number(req.params.id);
  try {
    const result = await bids.placeBid({ listingId, userId: user.id, amount: req.body.amount, now: nowSql() });
    req.session.flash = { type: 'success', text: `Bid placed: ${money(result.amount)}. You have the highest bid.` };
  } catch (err) {
    if (!(err instanceof bids.BidError)) throw err;
    req.session.flash = { type: 'error', text: err.message };
  }
  res.redirect(`/lots/${listingId}`);
}

async function toggleWatch(req, res) {
  const listingId = Number(req.params.id);
  const lot = await listings.getLot(listingId);
  if (!lot) return res.redirect('/');
  const watching = await account.toggleWatch(req.session.user.id, listingId, nowSql());
  req.session.flash = { type: 'success', text: watching ? 'Added to your watchlist.' : 'Removed from your watchlist.' };
  res.redirect(`/lots/${listingId}`);
}

module.exports = { home, showLot, placeBid, toggleWatch };
