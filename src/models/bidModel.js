// Placing a bid. Everything happens inside one transaction, and the lot row is
// locked (SELECT ... FOR UPDATE), so two people bidding at the same moment are
// handled one after the other instead of both "winning".
const db = require('../config/db');
const { money, minNextBid } = require('../lib/format');

class BidError extends Error {}

async function placeBid({ listingId, userId, amount, now }) {
  const value = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(value) || value <= 0) throw new BidError('Enter your bid as a dollar amount, for example 2500.');

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [[lot]] = await conn.query(
      `SELECT l.Listing_ID, l.Seller_ID, l.Starting_Bid, l.Status, s.Start_Time, s.End_Time, a.Title
         FROM AUCTIONLISTING l
         JOIN AUCTIONSESSION s ON s.Session_ID = l.Session_ID
         JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
        WHERE l.Listing_ID = ?
        FOR UPDATE OF l`,
      [listingId]
    );
    if (!lot) throw new BidError('That lot does not exist.');
    if (lot.Status !== 'Active' || now >= lot.End_Time) throw new BidError('Bidding on this lot has closed.');
    if (now < lot.Start_Time) throw new BidError('Bidding on this lot has not opened yet.');

    const [[bidder]] = await conn.query('SELECT User_Role, Account_Status FROM `USER` WHERE User_ID = ?', [userId]);
    if (!bidder || bidder.User_Role !== 'Buyer') throw new BidError('Only buyer accounts can bid. Register a buyer account to place bids.');
    if (bidder.Account_Status !== 'Active') throw new BidError(`Bidding is turned off while your account is ${bidder.Account_Status.toLowerCase()}.`);
    if (Number(lot.Seller_ID) === Number(userId)) throw new BidError('You cannot bid on your own lot.');

    const [[top]] = await conn.query(
      'SELECT Buyer_ID, Bid_Amount FROM BID WHERE Listing_ID = ? ORDER BY Bid_Amount DESC, Bid_Time LIMIT 1',
      [listingId]
    );
    if (top && Number(top.Buyer_ID) === Number(userId)) throw new BidError('You already have the highest bid on this lot.');

    const minimum = minNextBid(top ? top.Bid_Amount : null, lot.Starting_Bid);
    if (value < minimum) throw new BidError(`The lowest bid you can place is ${money(minimum)}.`);

    await conn.query('INSERT INTO BID (Listing_ID, Buyer_ID, Bid_Amount, Bid_Time) VALUES (?, ?, ?, ?)', [listingId, userId, value, now]);

    if (top) {
      await conn.query(
        `INSERT INTO NOTIFICATION (User_ID, Message, Sent_Time, Is_Read, Notification_Type, Listing_ID)
         VALUES (?, ?, ?, 0, 'Bid Update', ?)`,
        [top.Buyer_ID, `You were outbid on "${lot.Title}". The high bid is now ${money(value)}.`, now, listingId]
      );
    }

    await conn.commit();
    return { amount: value, title: lot.Title };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { placeBid, BidError };
