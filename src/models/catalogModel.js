/*
 * models/catalogModel.js: admin catalog tools: create auction sessions, add artworks,
 * and list artworks as lots (AUCTIONSESSION, ARTWORK and AUCTIONLISTING rows).
 *
 * Every create function checks its business rules first and throws a CatalogError with a
 * plain-English message if one is broken; the controller shows that message on the form.
 */
const db = require('../config/db');

// A rule was broken (e.g. "end before start"); shown to the admin on the form
class CatalogError extends Error {}

// Rounds a typed amount like "499.999" to cents (499.99 -> stored in a DECIMAL(10,2) column)
const money = (v) => Math.round(Number(v) * 100) / 100;

// ---------- lookups for the forms (fill the dropdown lists) ----------

// All artists, A to Z (the "Artist" dropdown)
async function getArtists() {
  const [rows] = await db.query('SELECT Artist_ID, Name FROM ARTIST ORDER BY Name');
  return rows;
}

// Accounts that may sell: role Seller and status Active (the "Seller" dropdown)
async function getActiveSellers() {
  const [rows] = await db.query(
    `SELECT User_ID, First_Name, Last_Name, Email FROM \`USER\`
      WHERE User_Role = 'Seller' AND Account_Status = 'Active'
      ORDER BY Last_Name, First_Name`
  );
  return rows;
}

// Sessions that haven't ended yet, so lots can still be added to them (the "Session" dropdown)
async function getSessionsAcceptingLots(now) {
  const [rows] = await db.query(
    `SELECT s.Session_ID, s.Session_Name, s.Start_Time, s.End_Time,
            (SELECT COUNT(*) FROM AUCTIONLISTING l WHERE l.Session_ID = s.Session_ID AND l.Status = 'Active') AS Lot_Count
       FROM AUCTIONSESSION s
      WHERE s.End_Time > ?
      ORDER BY s.Start_Time`,
    [now]
  );
  return rows;
}

// Artworks that can go up for auction: not already in an active listing and never sold.
// NOT EXISTS keeps an artwork only if no matching listing row is found.
async function getAvailableArtworks() {
  const [rows] = await db.query(
    `SELECT a.Artwork_ID, a.Title, a.Year_Created, ar.Name AS Artist_Name
       FROM ARTWORK a
       JOIN ARTIST ar ON ar.Artist_ID = a.Artist_ID
      WHERE NOT EXISTS (SELECT 1 FROM AUCTIONLISTING l
                         WHERE l.Artwork_ID = a.Artwork_ID AND l.Status IN ('Active', 'Sold'))
      ORDER BY ar.Name, a.Title`
  );
  return rows;
}

// ---------- create ----------

// New auction session. start/end arrive already converted to "YYYY-MM-DD HH:MM:SS" (or null if invalid).
// Because that format sorts in time order, plain string comparisons (end <= start) work.
async function createSession({ name, start, end, now }) {
  const sessionName = String(name || '').trim();
  if (!sessionName) throw new CatalogError('Give the session a name.');
  if (sessionName.length > 255) throw new CatalogError('Keep the session name under 255 characters.'); // VARCHAR(255)
  if (!start || !end) throw new CatalogError('Choose a start and end time.');
  if (end <= start) throw new CatalogError('The session has to end after it starts.');
  if (end <= now) throw new CatalogError('The end time is already in the past.');

  const [result] = await db.query(
    'INSERT INTO AUCTIONSESSION (Session_Name, Start_Time, End_Time) VALUES (?, ?, ?)',
    [sessionName, start, end]
  );
  return result.insertId; // the new Session_ID
}

// New artwork in the catalog. Year, genre and medium are optional (stored as NULL when blank).
async function createArtwork({ artistId, title, genre, year, medium, currentYear }) {
  const t = String(title || '').trim();
  if (!t) throw new CatalogError('Enter the artwork’s title.');
  // Blank year -> null; otherwise it must be a whole number between 1000 and this year
  const y = year === '' || year === undefined ? null : Number(year);
  if (y !== null && (!Number.isInteger(y) || y < 1000 || y > currentYear)) {
    throw new CatalogError(`Enter the year as a four-digit number no later than ${currentYear}, or leave it blank.`);
  }
  // Make sure the chosen artist really exists (forms can be tampered with)
  const [[artist]] = await db.query('SELECT Artist_ID FROM ARTIST WHERE Artist_ID = ?', [artistId]);
  if (!artist) throw new CatalogError('Choose an artist from the list.');

  const [result] = await db.query(
    'INSERT INTO ARTWORK (Artist_ID, Genre, Title, Year_Created, Medium) VALUES (?, ?, ?, ?, ?)',
    [artist.Artist_ID, String(genre || '').trim() || null, t, y, String(medium || '').trim() || null]
  );
  return result.insertId; // the new Artwork_ID
}

// Lists an artwork in a session. Runs in a transaction so the same artwork
// can't be listed twice by two people submitting at once.
async function createLot({ sessionId, artworkId, sellerId, startingBid, reservePrice, now }) {
  // Check the prices before touching the database
  const start = money(startingBid);
  const reserve = reservePrice === '' || reservePrice === undefined ? null : money(reservePrice); // blank = no reserve
  if (!Number.isFinite(start) || start <= 0) throw new CatalogError('Enter an opening bid above $0.');
  if (reserve !== null && (!Number.isFinite(reserve) || reserve < start)) {
    throw new CatalogError('The reserve price can’t be lower than the opening bid.');
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Rule: the session must exist and not have ended
    const [[session]] = await conn.query('SELECT Session_ID, End_Time FROM AUCTIONSESSION WHERE Session_ID = ?', [sessionId]);
    if (!session) throw new CatalogError('Choose a session from the list.');
    if (session.End_Time <= now) throw new CatalogError('That session has already ended. Choose an open or upcoming session.');

    // Rule: the artwork must exist and be free. Locking the artwork row (FOR UPDATE) makes a second,
    // simultaneous attempt to list it wait, and then see the first listing.
    const [[artwork]] = await conn.query('SELECT Artwork_ID, Title FROM ARTWORK WHERE Artwork_ID = ? FOR UPDATE', [artworkId]);
    if (!artwork) throw new CatalogError('Choose an artwork from the list.');
    const [[taken]] = await conn.query(
      `SELECT Status FROM AUCTIONLISTING WHERE Artwork_ID = ? AND Status IN ('Active', 'Sold') LIMIT 1`,
      [artworkId]
    );
    if (taken) {
      throw new CatalogError(taken.Status === 'Sold'
        ? `"${artwork.Title}" has already been sold.`
        : `"${artwork.Title}" is already listed in an open session.`);
    }

    // Rule: the seller must be an active Seller account
    const [[seller]] = await conn.query('SELECT User_Role, Account_Status FROM `USER` WHERE User_ID = ?', [sellerId]);
    if (!seller || seller.User_Role !== 'Seller') throw new CatalogError('Choose a seller account from the list.');
    if (seller.Account_Status !== 'Active') throw new CatalogError('That seller’s account isn’t active.');

    // All good: create the listing as Active
    const [result] = await conn.query(
      `INSERT INTO AUCTIONLISTING (Session_ID, Artwork_ID, Seller_ID, Starting_Bid, Reserve_Price, Status)
       VALUES (?, ?, ?, ?, ?, 'Active')`,
      [sessionId, artworkId, sellerId, start, reserve]
    );
    await conn.commit();
    return { listingId: result.insertId, title: artwork.Title };
  } catch (err) {
    await conn.rollback(); // undo if any rule failed
    throw err;
  } finally {
    conn.release();
  }
}

// Withdraw a lot that has no bids yet (sets Status = 'Cancelled').
// Lots with bids can't be withdrawn: bidders have a claim on them.
async function withdrawLot(listingId) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // Lock the listing so nobody can bid while we check it
    const [[lot]] = await conn.query(
      `SELECT l.Listing_ID, l.Status, a.Title FROM AUCTIONLISTING l
         JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
        WHERE l.Listing_ID = ? FOR UPDATE OF l`,
      [listingId]
    );
    if (!lot) throw new CatalogError('That lot does not exist.');
    if (lot.Status !== 'Active') throw new CatalogError('Only lots that are still open can be withdrawn.');
    const [[bids]] = await conn.query('SELECT COUNT(*) AS n FROM BID WHERE Listing_ID = ?', [listingId]);
    if (Number(bids.n) > 0) throw new CatalogError(`"${lot.Title}" already has bids, so it can’t be withdrawn.`);
    await conn.query(`UPDATE AUCTIONLISTING SET Status = 'Cancelled' WHERE Listing_ID = ?`, [listingId]);
    await conn.commit();
    return lot.Title;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  getArtists, getActiveSellers, getSessionsAcceptingLots, getAvailableArtworks,
  createSession, createArtwork, createLot, withdrawLot, CatalogError,
};
