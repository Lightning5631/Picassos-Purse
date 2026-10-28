// Auction lots (AUCTIONLISTING joined with ARTWORK, ARTIST and AUCTIONSESSION).
// Reserve_Price is never sent to the pages; only whether it has been met.
const db = require('../config/db');

const LOT_FIELDS = `
  l.Listing_ID, l.Session_ID, l.Seller_ID, l.Starting_Bid, l.Status,
  a.Artwork_ID, a.Title, a.Genre, a.Year_Created, a.Medium,
  ar.Artist_ID, ar.Name AS Artist_Name, ar.Birth_Year AS Artist_Birth_Year,
  s.Session_Name, s.Start_Time, s.End_Time,
  (SELECT MAX(b.Bid_Amount) FROM BID b WHERE b.Listing_ID = l.Listing_ID) AS High_Bid,
  (SELECT COUNT(*) FROM BID b WHERE b.Listing_ID = l.Listing_ID) AS Bid_Count,
  CASE WHEN (SELECT MAX(b.Bid_Amount) FROM BID b WHERE b.Listing_ID = l.Listing_ID) >= COALESCE(l.Reserve_Price, 0)
       THEN 1 ELSE 0 END AS Reserve_Met`;

const LOT_JOINS = `
  FROM AUCTIONLISTING l
  JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
  JOIN ARTIST ar ON ar.Artist_ID = a.Artist_ID
  JOIN AUCTIONSESSION s ON s.Session_ID = l.Session_ID`;

async function findLots(where, params = [], orderBy = 's.End_Time, l.Listing_ID', limit = null) {
  const sql = `SELECT ${LOT_FIELDS} ${LOT_JOINS} WHERE ${where} ORDER BY ${orderBy}${limit ? ' LIMIT ' + Number(limit) : ''}`;
  const [rows] = await db.query(sql, params);
  return rows;
}

// Lots in a session that is open right now
function getOpenLots(now) {
  return findLots(`l.Status = 'Active' AND s.Start_Time <= ? AND s.End_Time > ?`, [now, now]);
}

// Lots waiting for a session that hasn't started yet
function getUpcomingLots(now) {
  return findLots(`l.Status = 'Active' AND s.Start_Time > ?`, [now], 's.Start_Time, l.Listing_ID');
}

function getRecentlySold(limit = 6) {
  return findLots(`l.Status = 'Sold'`, [], 's.End_Time DESC, l.Listing_ID', limit);
}

function getLotsBySeller(sellerId) {
  return findLots('l.Seller_ID = ?', [sellerId], 's.End_Time DESC, l.Listing_ID');
}

async function getLot(listingId) {
  const rows = await findLots('l.Listing_ID = ?', [listingId]);
  return rows[0] || null;
}

async function getBids(listingId) {
  const [rows] = await db.query(
    `SELECT b.Bid_ID, b.Bid_Amount, b.Bid_Time, b.Buyer_ID, u.First_Name, u.Last_Name
       FROM BID b
       JOIN \`USER\` u ON u.User_ID = b.Buyer_ID
      WHERE b.Listing_ID = ?
      ORDER BY b.Bid_Amount DESC, b.Bid_Time`,
    [listingId]
  );
  return rows;
}

module.exports = { findLots, getOpenLots, getUpcomingLots, getRecentlySold, getLotsBySeller, getLot, getBids };
