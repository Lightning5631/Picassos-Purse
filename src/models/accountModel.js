/*
 * models/accountModel.js: everything on the "My account" page:
 * bids, invoices, watchlist and notifications for one user.
 */
const db = require('../config/db');
const { findLots } = require('./listingModel'); // reuse the general lot query for the watchlist

// One row per lot the user has bid on, with their best bid (My_High) and the lot's high bid (High_Bid).
// GROUP BY collapses many bids on the same lot into one row; MAX() picks this user's highest.
async function getMyBids(userId) {
  const [rows] = await db.query(
    `SELECT l.Listing_ID, l.Status, a.Artwork_ID, a.Title, ar.Name AS Artist_Name, s.End_Time,
            MAX(b.Bid_Amount) AS My_High,
            (SELECT MAX(b2.Bid_Amount) FROM BID b2 WHERE b2.Listing_ID = l.Listing_ID) AS High_Bid
       FROM BID b
       JOIN AUCTIONLISTING l ON l.Listing_ID = b.Listing_ID
       JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
       JOIN ARTIST ar ON ar.Artist_ID = a.Artist_ID
       JOIN AUCTIONSESSION s ON s.Session_ID = l.Session_ID
      WHERE b.Buyer_ID = ?
      GROUP BY l.Listing_ID, l.Status, a.Artwork_ID, a.Title, ar.Name, s.End_Time
      ORDER BY s.End_Time DESC`,
    [userId]
  );
  // Turn the raw numbers into a status word for the page
  return rows.map((r) => {
    const leading = Number(r.My_High) >= Number(r.High_Bid);   // is my best bid the top bid?
    const state = {
      Active: leading ? 'Leading' : 'Outbid',  // still running
      Sold: leading ? 'Won' : 'Outbid',        // finished and sold
      Unsold: 'Reserve not met',               // finished, nobody reached the reserve
      Cancelled: 'Cancelled',                  // withdrawn by the gallery
    }[r.Status] || r.Status;
    return { ...r, State: state };             // same row plus the new State field
  });
}

// The user's invoices. Total, Paid and the latest shipment are worked out with subqueries:
//   Total    = sum of the invoice's line items (INVOICEDETAIL)
//   Paid     = sum of its payments (PAYMENT); COALESCE turns "no rows" (NULL) into 0
//   Shipping = status of the newest shipment; Tracking = carrier + tracking number, if any
async function getMyInvoices(userId) {
  const [rows] = await db.query(
    `SELECT h.Invoice_ID, h.Invoice_Date, h.Due_Date, h.Payment_Status, s.Session_Name,
            (SELECT COALESCE(SUM(d.Sale_Price), 0) FROM INVOICEDETAIL d WHERE d.Invoice_ID = h.Invoice_ID) AS Total,
            (SELECT COALESCE(SUM(p.Amount_Paid), 0) FROM PAYMENT p WHERE p.Invoice_ID = h.Invoice_ID) AS Paid,
            (SELECT sh.Shipping_Status FROM SHIPPING sh WHERE sh.Invoice_ID = h.Invoice_ID ORDER BY sh.Shipping_ID DESC LIMIT 1) AS Shipping_Status,
            (SELECT CONCAT(sh.Carrier, ' ', sh.Tracking_Number) FROM SHIPPING sh
              WHERE sh.Invoice_ID = h.Invoice_ID AND sh.Tracking_Number IS NOT NULL ORDER BY sh.Shipping_ID DESC LIMIT 1) AS Tracking
       FROM INVOICEHEADER h
       JOIN AUCTIONSESSION s ON s.Session_ID = h.Session_ID
      WHERE h.Buyer_ID = ?
      ORDER BY h.Invoice_Date DESC`,
    [userId]
  );
  return rows;
}

// Lots on the user's watchlist, open lots first, then by closing time
function getWatchlist(userId) {
  return findLots(
    'l.Listing_ID IN (SELECT w.Listing_ID FROM WATCHLIST w WHERE w.User_ID = ?)',
    [userId],
    "CASE WHEN l.Status = 'Active' THEN 0 ELSE 1 END, s.End_Time"
  );
}

// true if this user already watches this lot
async function isWatching(userId, listingId) {
  const [rows] = await db.query('SELECT 1 FROM WATCHLIST WHERE User_ID = ? AND Listing_ID = ?', [userId, listingId]);
  return rows.length > 0;
}

// Adds the lot to the watchlist, or removes it if it's already there. Returns true if now watching.
// (WATCHLIST has UNIQUE(User_ID, Listing_ID), so a lot can't be added twice.)
async function toggleWatch(userId, listingId, now) {
  if (await isWatching(userId, listingId)) {
    await db.query('DELETE FROM WATCHLIST WHERE User_ID = ? AND Listing_ID = ?', [userId, listingId]);
    return false;
  }
  await db.query('INSERT INTO WATCHLIST (User_ID, Listing_ID, Date_Added) VALUES (?, ?, ?)', [userId, listingId, now]);
  return true;
}

// The user's newest notifications (8 by default). Number(limit) guarantees LIMIT gets a plain number.
async function getNotifications(userId, limit = 8) {
  const [rows] = await db.query(
    `SELECT Notification_ID, Message, Sent_Time, Is_Read, Notification_Type, Listing_ID
       FROM NOTIFICATION WHERE User_ID = ?
      ORDER BY Sent_Time DESC, Notification_ID DESC
      LIMIT ${Number(limit)}`,
    [userId]
  );
  return rows;
}

// Marks all of a user's unread notifications as read (after the account page shows them once)
async function markNotificationsRead(userId) {
  await db.query('UPDATE NOTIFICATION SET Is_Read = 1 WHERE User_ID = ? AND Is_Read = 0', [userId]);
}

module.exports = { getMyBids, getMyInvoices, getWatchlist, isWatching, toggleWatch, getNotifications, markNotificationsRead };
