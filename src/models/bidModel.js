/*
 * models/bidModel.js: placing a bid (the heart of the auction engine).
 *
 * Everything happens inside one TRANSACTION: either every step succeeds and is saved
 * together (COMMIT), or any failure undoes all of it (ROLLBACK), so the database is
 * never left half-updated.
 *
 * The lot row is also LOCKED (SELECT ... FOR UPDATE). If two people bid on the same lot
 * at the same instant, the second one waits until the first finishes, then sees the new
 * high bid. Without the lock both could read the same old high bid and both "win".
 */
const db = require('../config/db');
const { money, minNextBid } = require('../lib/format');

// A rule was broken (bid too low, session closed...). The controller shows err.message to the
// user. Any other kind of error is a real bug/outage and goes to the error page instead.
class BidError extends Error {}

async function placeBid({ listingId, userId, amount, now }) {
  // Round to cents and make sure it's a positive number
  const value = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(value) || value <= 0) throw new BidError('Enter your bid as a dollar amount, for example 2500.');

  // A transaction needs one dedicated connection from the pool (all its statements must use it)
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Step 1: load the lot and its session, locking the AUCTIONLISTING row ("OF l") until we finish.
    // [[lot]] takes the first row of the result (undefined if there's none).
    const [[lot]] = await conn.query(
      `SELECT l.Listing_ID, l.Seller_ID, l.Starting_Bid, l.Status, s.Start_Time, s.End_Time, a.Title
         FROM AUCTIONLISTING l
         JOIN AUCTIONSESSION s ON s.Session_ID = l.Session_ID
         JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
        WHERE l.Listing_ID = ?
        FOR UPDATE OF l`,
      [listingId]
    );
    // Step 2: is the lot open for bidding right now?
    if (!lot) throw new BidError('That lot does not exist.');
    if (lot.Status !== 'Active' || now >= lot.End_Time) throw new BidError('Bidding on this lot has closed.');
    if (now < lot.Start_Time) throw new BidError('Bidding on this lot has not opened yet.');

    // Step 3: is this person allowed to bid? (read fresh from the database, not from their login session,
    // so a suspension takes effect immediately)
    const [[bidder]] = await conn.query('SELECT User_Role, Account_Status FROM `USER` WHERE User_ID = ?', [userId]);
    if (!bidder || bidder.User_Role !== 'Buyer') throw new BidError('Only buyer accounts can bid. Register a buyer account to place bids.');
    if (bidder.Account_Status !== 'Active') throw new BidError(`Bidding is turned off while your account is ${bidder.Account_Status.toLowerCase()}.`);
    if (Number(lot.Seller_ID) === Number(userId)) throw new BidError('You cannot bid on your own lot.');

    // Step 4: find the current highest bid (earliest one wins a tie)
    const [[top]] = await conn.query(
      'SELECT Buyer_ID, Bid_Amount FROM BID WHERE Listing_ID = ? ORDER BY Bid_Amount DESC, Bid_Time LIMIT 1',
      [listingId]
    );
    // Don't let someone bid against themselves
    if (top && Number(top.Buyer_ID) === Number(userId)) throw new BidError('You already have the highest bid on this lot.');

    // Step 5: is the bid high enough? (opening bid if no bids yet, otherwise high bid + increment)
    const minimum = minNextBid(top ? top.Bid_Amount : null, lot.Starting_Bid);
    if (value < minimum) throw new BidError(`The lowest bid you can place is ${money(minimum)}.`);

    // Step 6: save the bid
    await conn.query('INSERT INTO BID (Listing_ID, Buyer_ID, Bid_Amount, Bid_Time) VALUES (?, ?, ?, ?)', [listingId, userId, value, now]);

    // Step 7: tell the previous leader they've been outbid (Is_Read = 0 means unread)
    if (top) {
      await conn.query(
        `INSERT INTO NOTIFICATION (User_ID, Message, Sent_Time, Is_Read, Notification_Type, Listing_ID)
         VALUES (?, ?, ?, 0, 'Bid Update', ?)`,
        [top.Buyer_ID, `You were outbid on "${lot.Title}". The high bid is now ${money(value)}.`, now, listingId]
      );
    }

    // Everything passed: make the bid and notification permanent (this also releases the lock)
    await conn.commit();
    return { amount: value, title: lot.Title };
  } catch (err) {
    // Any failure above: undo everything from this transaction, then pass the error on
    await conn.rollback();
    throw err;
  } finally {
    // Always give the connection back to the pool, success or failure
    conn.release();
  }
}

module.exports = { placeBid, BidError };
