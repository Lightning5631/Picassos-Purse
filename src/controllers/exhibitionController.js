const exhibitions = require('../models/exhibitionModel');
const { nowSql } = require('../lib/format');

async function list(req, res) {
  const now = nowSql();
  const all = await exhibitions.getExhibitions();
  const state = (e) => {
    if (e.Start_Date > now) return 'upcoming';
    if (e.End_Date && e.End_Date < now) return 'past';
    return 'current';
  };
  res.render('exhibitions', {
    title: 'Exhibitions',
    current: all.filter((e) => state(e) === 'current'),
    upcoming: all.filter((e) => state(e) === 'upcoming').reverse(),
    past: all.filter((e) => state(e) === 'past'),
  });
}

module.exports = { list };
