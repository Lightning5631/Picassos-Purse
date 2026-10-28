// Admin catalog tools: create auction sessions, add artworks, and list artworks as lots.
const db = require('../config/db');

class CatalogError extends Error {}

const money = (v) => Math.round(Number(v) * 100) / 100;

// ---------- lookups for the forms ----------

async function getArtists() {
  const [rows] = await db.query('SELECT Artist_ID, Name FROM ARTIST ORDER BY Name');
  return rows;
}

async function getActiveSellers() {
  const [rows] = await db.query(
    `SELECT User_ID, First_Name, Last_Name, Email FROM \`USER\`
      WHERE User_Role = 'Seller' AND Account_Status = 'Active'
      ORDER BY Last_Name, First_Name`
  );
  return rows;
}

// Sessions that haven't ended yet, so lots can still be added to them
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

// Artworks that can go up for auction: not already in an active listing and never sold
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

async function createSession({ name, start, end, now }) {
  const sessionName = String(name || '').trim();
  if (!sessionName) throw new CatalogError('Give the session a name.');
  if (sessionName.length > 255) throw new CatalogError('Keep the session name under 255 characters.');
  if (!start || !end) throw new CatalogError('Choose a start and end time.');
  if (end <= start) throw new CatalogError('The session has to end after it starts.');
  if (end <= now) throw new CatalogError('The end time is already in the past.');

  const [result] = await db.query(
    'INSERT INTO AUCTIONSESSION (Session_Name, Start_Time, End_Time) VALUES (?, ?, ?)',
    [sessionName, start, end]
  );
  return result.insertId;
}

async function createArtwork({ artistId, title, genre, year, medium, currentYear }) {
  const t = String(title || '').trim();
  if (!t) throw new CatalogError('Enter the artwork’s title.');
  const y = year === '' || year === undefined ? null : Number(year);
  if (y !== null && (!Number.isInteger(y) || y < 1000 || y > currentYear)) {
    throw new CatalogError(`Enter the year as a four-digit number no later than ${currentYear}, or leave it blank.`);
  }
  const [[artist]] = await db.query('SELECT Artist_ID FROM ARTIST WHERE Artist_ID = ?', [artistId]);
  if (!artist) throw new CatalogError('Choose an artist from the list.');

  const [result] = await db.query(
    'INSERT INTO ARTWORK (Artist_ID, Genre, Title, Year_Created, Medium) VALUES (?, ?, ?, ?, ?)',
    [artist.Artist_ID, String(genre || '').trim() || null, t, y, String(medium || '').trim() || null]
  );
  return result.insertId;
}

// Lists an artwork in a session. Runs in a transaction so the same artwork
// can't be listed twice by two people submitting at once.
async function createLot({ sessionId, artworkId, sellerId, startingBid, reservePrice, now }) {
  const start = money(startingBid);
  const reserve = reservePrice === '' || reservePrice === undefined ? null : money(reservePrice);
  if (!Number.isFinite(start) || start <= 0) throw new CatalogError('Enter an opening bid above $0.');
  if (reserve !== null && (!Number.isFinite(reserve) || reserve < start)) {
    throw new CatalogError('The reserve price can’t be lower than the opening bid.');
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [[session]] = await conn.query('SELECT Session_ID, End_Time FROM AUCTIONSESSION WHERE Session_ID = ?', [sessionId]);
    if (!session) throw new CatalogError('Choose a session from the list.');
    if (session.End_Time <= now) throw new CatalogError('That session has already ended. Choose an open or upcoming session.');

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

    const [[seller]] = await conn.query('SELECT User_Role, Account_Status FROM `USER` WHERE User_ID = ?', [sellerId]);
    if (!seller || seller.User_Role !== 'Seller') throw new CatalogError('Choose a seller account from the list.');
    if (seller.Account_Status !== 'Active') throw new CatalogError('That seller’s account isn’t active.');

    const [result] = await conn.query(
      `INSERT INTO AUCTIONLISTING (Session_ID, Artwork_ID, Seller_ID, Starting_Bid, Reserve_Price, Status)
       VALUES (?, ?, ?, ?, ?, 'Active')`,
      [sessionId, artworkId, sellerId, start, reserve]
    );
    await conn.commit();
    return { listingId: result.insertId, title: artwork.Title };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// Withdraw a lot that has no bids yet (sets Status = 'Cancelled')
async function withdrawLot(listingId) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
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
