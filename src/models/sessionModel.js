// Admin tools: session overview and closing a session.
const db = require('../config/db');
const { money, addDays, date } = require('../lib/format');

class SessionError extends Error {}

// Sessions that still have lots marked Active (open, upcoming, or ended but not yet settled)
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

// Uses the finance view from the security deliverables
async function getFinanceSummary() {
  const [[totals]] = await db.query(
    `SELECT COUNT(*) AS Open_Invoices, COALESCE(SUM(Balance_Due), 0) AS Outstanding
       FROM VW_FinanceInvoiceOverview WHERE Balance_Due > 0`
  );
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
 */
async function closeSession(sessionId, now, { endNow = false } = {}) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [[session]] = await conn.query('SELECT * FROM AUCTIONSESSION WHERE Session_ID = ? FOR UPDATE', [sessionId]);
    if (!session) throw new SessionError('That session does not exist.');
    if (session.End_Time > now) {
      if (!endNow) throw new SessionError(`${session.Session_Name} is still open until ${date(session.End_Time)}.`);
      if (session.Start_Time > now) throw new SessionError(`${session.Session_Name} has not started yet, so there is nothing to settle.`);
      await conn.query('UPDATE AUCTIONSESSION SET End_Time = ? WHERE Session_ID = ?', [now, sessionId]);
      session.End_Time = now;
    }
    const closedAt = session.End_Time; // invoices are dated when bidding actually ended

    const [lots] = await conn.query(
      `SELECT l.Listing_ID, l.Artwork_ID, l.Reserve_Price, a.Title
         FROM AUCTIONLISTING l JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
        WHERE l.Session_ID = ? AND l.Status = 'Active'
        FOR UPDATE OF l`,
      [sessionId]
    );

    const winners = new Map(); // Buyer_ID -> [{ lot, price }]
    let unsold = 0;
    for (const lot of lots) {
      const [[top]] = await conn.query(
        'SELECT Buyer_ID, Bid_Amount FROM BID WHERE Listing_ID = ? ORDER BY Bid_Amount DESC, Bid_Time LIMIT 1',
        [lot.Listing_ID]
      );
      const sold = top && Number(top.Bid_Amount) >= Number(lot.Reserve_Price || 0);
      await conn.query('UPDATE AUCTIONLISTING SET Status = ? WHERE Listing_ID = ?', [sold ? 'Sold' : 'Unsold', lot.Listing_ID]);
      if (sold) {
        if (!winners.has(top.Buyer_ID)) winners.set(top.Buyer_ID, []);
        winners.get(top.Buyer_ID).push({ lot, price: Number(top.Bid_Amount) });
      } else {
        unsold++;
      }
    }

    const dueDate = addDays(closedAt, 30);
    for (const [buyerId, won] of winners) {
      const [header] = await conn.query(
        `INSERT INTO INVOICEHEADER (Buyer_ID, Session_ID, Invoice_Date, Due_Date, Payment_Status)
         VALUES (?, ?, ?, ?, 'Pending')`,
        [buyerId, sessionId, closedAt, dueDate]
      );
      for (const { lot, price } of won) {
        await conn.query('INSERT INTO INVOICEDETAIL (Invoice_ID, Artwork_ID, Sale_Price) VALUES (?, ?, ?)', [header.insertId, lot.Artwork_ID, price]);
        await conn.query(
          `INSERT INTO NOTIFICATION (User_ID, Message, Sent_Time, Is_Read, Notification_Type, Listing_ID)
           VALUES (?, ?, ?, 0, 'Auction Alert', ?)`,
          [buyerId, `You won "${lot.Title}" for ${money(price)}. Invoice #${header.insertId} is due ${date(dueDate)}.`, now, lot.Listing_ID]
        );
      }
    }

    await conn.commit();
    const soldCount = [...winners.values()].reduce((n, w) => n + w.length, 0);
    return { name: session.Session_Name, sold: soldCount, unsold, invoices: winners.size };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// Sessions whose bidding has ended but still have lots marked Active (used by the auto-close job)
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
