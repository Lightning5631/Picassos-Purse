const db = require('../config/db');

// Every exhibition with its location and the artworks hung in it
async function getExhibitions() {
  const [exhibitions] = await db.query(
    `SELECT e.Exhibition_ID, e.Exhibition_Name, e.Start_Date, e.End_Date,
            loc.Location_Name, loc.City, loc.State
       FROM EXHIBITION e
       JOIN LOCATION loc ON loc.Location_ID = e.Location_ID
      ORDER BY e.Start_Date DESC`
  );
  const [works] = await db.query(
    `SELECT ea.Exhibition_ID, ea.Display_Section, a.Artwork_ID, a.Title, ar.Name AS Artist_Name
       FROM EXHIBITIONARTWORK ea
       JOIN ARTWORK a ON a.Artwork_ID = ea.Artwork_ID
       JOIN ARTIST ar ON ar.Artist_ID = a.Artist_ID
      ORDER BY ea.Exhibition_ID, ea.Display_Section, a.Title`
  );
  return exhibitions.map((e) => ({
    ...e,
    Artworks: works.filter((w) => w.Exhibition_ID === e.Exhibition_ID),
  }));
}

module.exports = { getExhibitions };
