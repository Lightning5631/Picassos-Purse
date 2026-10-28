/*
 * controllers/exhibitionController.js: the Exhibitions page (GET /exhibitions).
 */
const exhibitions = require('../models/exhibitionModel');
const { nowSql } = require('../lib/format');

async function list(req, res) {
  const now = nowSql();
  const all = await exhibitions.getExhibitions();
  // Sort each exhibition into on view now / opening soon / past, by its dates
  const state = (e) => {
    if (e.Start_Date > now) return 'upcoming';                 // hasn't opened
    if (e.End_Date && e.End_Date < now) return 'past';         // has closed (no end date = still running)
    return 'current';
  };
  res.render('exhibitions', {
    title: 'Exhibitions',
    current: all.filter((e) => state(e) === 'current'),
    upcoming: all.filter((e) => state(e) === 'upcoming').reverse(), // soonest first
    past: all.filter((e) => state(e) === 'past'),
  });
}

module.exports = { list };
