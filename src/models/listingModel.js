/*
 * models/listingModel.js: reading auction lots.
 *
 * A "lot" on the site = one AUCTIONLISTING row joined with its ARTWORK, ARTIST and AUCTIONSESSION.
 * Reserve_Price is never sent to the pages; only whether it has been met (Reserve_Met = 1 or 0),
 * the same way real auction houses keep the reserve secret.
 *
 * Every function here returns a Promise (database calls take time), so callers use `await`.
 */
const db = require('../config/db'); // the shared MySQL connection pool

// The columns every lot query returns. The three (SELECT ...) parts are "correlated subqueries":
// for each listing row, MySQL looks up its highest bid, its number of bids, and whether that
// highest bid reaches the reserve price (no reserve = treated as 0, so any bid meets it).
const LOT_FIELDS = `
  l.Listing_ID, l.Session_ID, l.Seller_ID, l.Starting_Bid, l.Status,
  a.Artwork_ID, a.Title, a.Genre, a.Year_Created, a.Medium,
  ar.Artist_ID, ar.Name AS Artist_Name, ar.Birth_Year AS Artist_Birth_Year,
  s.Session_Name, s.Start_Time, s.End_Time,
  (SELECT MAX(b.Bid_Amount) FROM BID b WHERE b.Listing_ID = l.Listing_ID) AS High_Bid,
  (SELECT COUNT(*) FROM BID b WHERE b.Listing_ID = l.Listing_ID) AS Bid_Count,
  CASE WHEN (SELECT MAX(b.Bid_Amount) FROM BID b WHERE b.Listing_ID = l.Listing_ID) >= COALESCE(l.Reserve_Price, 0)
       THEN 1 ELSE 0 END AS Reserve_Met`;

// The joins that connect a listing to its artwork, artist and session
const LOT_JOINS = `
  FROM AUCTIONLISTING l
  JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
  JOIN ARTIST ar ON ar.Artist_ID = a.Artist_ID
  JOIN AUCTIONSESSION s ON s.Session_ID = l.Session_ID`;

// The one general-purpose lot query; the functions below just pass different filters.
//   where   = SQL condition with ? placeholders, e.g. 'l.Listing_ID = ?'
//   params  = the values for those ? placeholders (mysql2 escapes them, which prevents SQL injection)
//   orderBy = sort order;  limit = optional max number of rows
async function findLots(where, params = [], orderBy = 's.End_Time, l.Listing_ID', limit = null) {
  const sql = `SELECT ${LOT_FIELDS} ${LOT_JOINS} WHERE ${where} ORDER BY ${orderBy}${limit ? ' LIMIT ' + Number(limit) : ''}`;
  const [rows] = await db.query(sql, params); // mysql2 returns [rows, columnInfo]; we only need rows
  return rows;
}

// Lots in a session that is open right now (started, not yet ended)
function getOpenLots(now) {
  return findLots(`l.Status = 'Active' AND s.Start_Time <= ? AND s.End_Time > ?`, [now, now]);
}

// Lots waiting for a session that hasn't started yet
function getUpcomingLots(now) {
  return findLots(`l.Status = 'Active' AND s.Start_Time > ?`, [now], 's.Start_Time, l.Listing_ID');
}

// The most recent sales, newest first (home page "Recent results")
function getRecentlySold(limit = 6) {
  return findLots(`l.Status = 'Sold'`, [], 's.End_Time DESC, l.Listing_ID', limit);
}

// Everything a seller has listed (seller's account page)
function getLotsBySeller(sellerId) {
  return findLots('l.Seller_ID = ?', [sellerId], 's.End_Time DESC, l.Listing_ID');
}

// One lot by its Listing_ID, or null if it doesn't exist
async function getLot(listingId) {
  const rows = await findLots('l.Listing_ID = ?', [listingId]);
  return rows[0] || null;
}

// A lot's bid history with each bidder's name, highest bid first.
// USER is in backticks because USER is also a MySQL keyword.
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
