/*
 * models/exhibitionModel.js: reading exhibitions for the Exhibitions page.
 */
const db = require('../config/db');

// Every exhibition with its location and the artworks hung in it.
// Two queries instead of one big join: one for the exhibitions, one for all exhibition artworks,
// then JavaScript attaches each artwork to its exhibition.
async function getExhibitions() {
  // Query 1: exhibitions + where they're held, newest first
  const [exhibitions] = await db.query(
    `SELECT e.Exhibition_ID, e.Exhibition_Name, e.Start_Date, e.End_Date,
            loc.Location_Name, loc.City, loc.State
       FROM EXHIBITION e
       JOIN LOCATION loc ON loc.Location_ID = e.Location_ID
      ORDER BY e.Start_Date DESC`
  );
  // Query 2: every artwork placed in any exhibition (EXHIBITIONARTWORK is the many-to-many link table)
  const [works] = await db.query(
    `SELECT ea.Exhibition_ID, ea.Display_Section, a.Artwork_ID, a.Title, ar.Name AS Artist_Name
       FROM EXHIBITIONARTWORK ea
       JOIN ARTWORK a ON a.Artwork_ID = ea.Artwork_ID
       JOIN ARTIST ar ON ar.Artist_ID = a.Artist_ID
      ORDER BY ea.Exhibition_ID, ea.Display_Section, a.Title`
  );
  // Give each exhibition an Artworks list containing only its own artworks
  return exhibitions.map((e) => ({
    ...e,
    Artworks: works.filter((w) => w.Exhibition_ID === e.Exhibition_ID),
  }));
}

module.exports = { getExhibitions };
