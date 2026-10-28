/*
 * models/sessionModel.js: auction sessions: the admin overview, the finance summary,
 * and CLOSING a session (deciding winners and creating invoices).
 */
const db = require('../config/db');
const { money, addDays, date } = require('../lib/format');

// A rule was broken (e.g. "session still open"); the controller shows the message to the admin
class SessionError extends Error {}

// Sessions that still have lots marked Active (open, upcoming, or ended but not yet settled),
// with how many active lots and bids each has. Shown on the admin overview.
async function getSessionsToManage() {
  const [rows] = await db.query(
    `SELECT s.Session_ID, s.Session_Name, s.Start_Time, s.End_Time,
            COUNT(l.Listing_ID) AS Lot_Count,
            (SELECT COUNT(*) FROM BID b JOIN AUCTIONLISTING l2 ON l2.Listing_ID = b.Listing_ID
              WHERE l2.Session_ID = s.Session_ID AND l2.Status = 'Active') AS Bid_Count
       FROM AUCTIONSESSION s
       JOIN AUCTIONLISTING l ON l.Session_ID = s.Session_ID AND l.Status = 'Active'
      GROUP BY s.Session_ID, s.Session_Name, s.Start_Time, s.End_Time
      ORDER BY s.Start_Time`
  );
  return rows;
}

// Money owed to the gallery. Uses the VW_FinanceInvoiceOverview VIEW from the security deliverables,
// which already works out each invoice's total, amount paid and balance.
async function getFinanceSummary() {
  // How many invoices still have a balance, and the total owed
  const [[totals]] = await db.query(
    `SELECT COUNT(*) AS Open_Invoices, COALESCE(SUM(Balance_Due), 0) AS Outstanding
       FROM VW_FinanceInvoiceOverview WHERE Balance_Due > 0`
  );
  // The 8 newest invoices for the overview table
  const [recent] = await db.query(
    `SELECT Invoice_ID, Buyer_Name, Invoice_Date, Due_Date, Payment_Status, Invoice_Total, Total_Paid, Balance_Due
       FROM VW_FinanceInvoiceOverview
      ORDER BY Invoice_Date DESC, Invoice_ID DESC
      LIMIT 8`
  );
  return { ...totals, recent };
}

/*
 * Settles a session:
 *  - each Active lot whose top bid meets the reserve becomes Sold, the rest Unsold
 *  - each winner gets one invoice (header + one line per artwork won), due in 30 days
 *  - each winner gets a notification
 * With endNow = true, an open session is ended immediately first (handy for demos).
 * Called by the admin "Close and settle" button and by the auto-close job.
 * Runs as one transaction, so a session is either fully settled or not touched at all.
 */
async function closeSession(sessionId, now, { endNow = false } = {}) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Lock the session row so the button and the auto-close job can't settle it at the same time
    const [[session]] = await conn.query('SELECT * FROM AUCTIONSESSION WHERE Session_ID = ? FOR UPDATE', [sessionId]);
    if (!session) throw new SessionError('That session does not exist.');
    if (session.End_Time > now) {                       // bidding hasn't ended yet
      if (!endNow) throw new SessionError(`${session.Session_Name} is still open until ${date(session.End_Time)}.`);
      if (session.Start_Time > now) throw new SessionError(`${session.Session_Name} has not started yet, so there is nothing to settle.`);
      // "End and settle": move the end time to right now
      await conn.query('UPDATE AUCTIONSESSION SET End_Time = ? WHERE Session_ID = ?', [now, sessionId]);
      session.End_Time = now;
    }
    const closedAt = session.End_Time; // invoices are dated when bidding actually ended

    // Every lot in this session that hasn't been settled yet (locked so no bid can sneak in)
    const [lots] = await conn.query(
      `SELECT l.Listing_ID, l.Artwork_ID, l.Reserve_Price, a.Title
         FROM AUCTIONLISTING l JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
        WHERE l.Session_ID = ? AND l.Status = 'Active'
        FOR UPDATE OF l`,
      [sessionId]
    );

    // Decide each lot. winners groups the wins by buyer so each buyer gets ONE invoice per session.
    const winners = new Map(); // Buyer_ID -> [{ lot, price }]
    let unsold = 0;
    for (const lot of lots) {
      // The highest bid (earliest wins a tie)
      const [[top]] = await conn.query(
        'SELECT Buyer_ID, Bid_Amount FROM BID WHERE Listing_ID = ? ORDER BY Bid_Amount DESC, Bid_Time LIMIT 1',
        [lot.Listing_ID]
      );
      // Sold only if there is a bid AND it meets the reserve (no reserve = 0)
      const sold = top && Number(top.Bid_Amount) >= Number(lot.Reserve_Price || 0);
      await conn.query('UPDATE AUCTIONLISTING SET Status = ? WHERE Listing_ID = ?', [sold ? 'Sold' : 'Unsold', lot.Listing_ID]);
      if (sold) {
        if (!winners.has(top.Buyer_ID)) winners.set(top.Buyer_ID, []);
        winners.get(top.Buyer_ID).push({ lot, price: Number(top.Bid_Amount) }); // the winning bid is the sale price
      } else {
        unsold++;
      }
    }

    // Create the invoices: one INVOICEHEADER per winner, one INVOICEDETAIL line per artwork won
    const dueDate = addDays(closedAt, 30);
    for (const [buyerId, won] of winners) {
      const [header] = await conn.query(
        `INSERT INTO INVOICEHEADER (Buyer_ID, Session_ID, Invoice_Date, Due_Date, Payment_Status)
         VALUES (?, ?, ?, ?, 'Pending')`,
        [buyerId, sessionId, closedAt, dueDate]
      );
      for (const { lot, price } of won) {
        // header.insertId = the new Invoice_ID that MySQL just assigned
        await conn.query('INSERT INTO INVOICEDETAIL (Invoice_ID, Artwork_ID, Sale_Price) VALUES (?, ?, ?)', [header.insertId, lot.Artwork_ID, price]);
        // Tell the winner
        await conn.query(
          `INSERT INTO NOTIFICATION (User_ID, Message, Sent_Time, Is_Read, Notification_Type, Listing_ID)
           VALUES (?, ?, ?, 0, 'Auction Alert', ?)`,
          [buyerId, `You won "${lot.Title}" for ${money(price)}. Invoice #${header.insertId} is due ${date(dueDate)}.`, now, lot.Listing_ID]
        );
      }
    }

    // Save everything at once
    await conn.commit();
    // Summary for the admin message / server log
    const soldCount = [...winners.values()].reduce((n, w) => n + w.length, 0);
    return { name: session.Session_Name, sold: soldCount, unsold, invoices: winners.size };
  } catch (err) {
    await conn.rollback(); // undo everything if any step failed
    throw err;
  } finally {
    conn.release();        // give the connection back to the pool
  }
}

// Sessions whose bidding has ended but still have lots marked Active (used by the auto-close job).
// DISTINCT because the join returns one row per lot; we want each session once.
async function getSessionsToSettle(now) {
  const [rows] = await db.query(
    `SELECT DISTINCT s.Session_ID, s.End_Time
       FROM AUCTIONSESSION s
       JOIN AUCTIONLISTING l ON l.Session_ID = s.Session_ID AND l.Status = 'Active'
      WHERE s.End_Time <= ?
      ORDER BY s.End_Time`,
    [now]
  );
  return rows;
}

module.exports = { getSessionsToSettle, getSessionsToManage, getFinanceSummary, closeSession, SessionError };
