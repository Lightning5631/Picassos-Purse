/*
 * lib/art.js: placeholder artwork images.
 *
 * The database has no artwork images, so each artwork gets its own abstract
 * "painting" drawn as SVG (vector graphics written as text). The drawing is seeded
 * by the Artwork_ID, so the same artwork always looks the same everywhere on the site.
 * This file is purely visual; it never touches the database.
 */

// Eight color palettes (5 colors each). An artwork picks one based on its ID.
// AI created this section as I struggle with colors. 
// As well as the formulas for the auto-generated paintings.
const PALETTES = [
  ['#1f3a5f', '#e3b23c', '#c84b31', '#f2efe6', '#4f7c82'],
  ['#2d2a32', '#ddd92a', '#eae151', '#5b8e7d', '#f4f1bb'],
  ['#3d1f2b', '#c96f53', '#e8c39e', '#7a9e9f', '#f0e5d8'],
  ['#0e3b43', '#f26b38', '#f7d488', '#3a7d7c', '#e9ece5'],
  ['#25283d', '#8f3985', '#cbb3bf', '#f3d34a', '#ece6f0'],
  ['#2f3e46', '#cad2c5', '#84a98c', '#d64933', '#f1f3ee'],
  ['#1b263b', '#e0a458', '#a63446', '#c5d0d9', '#f4f4f0'],
  ['#3b2f2f', '#d9a441', '#467599', '#f2e8cf', '#9c3d54'],
];

// A tiny "seeded" random number generator (the mulberry32 algorithm).
// Unlike Math.random(), the same seed always produces the same sequence of numbers,
// which is what keeps each artwork's picture identical on every page load.
function rng(seed) {
  let a = (seed * 2654435761) >>> 0;          // spread nearby IDs (500, 501...) far apart
  return () => {                              // each call returns the next number between 0 and 1
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Makes a title safe to put inside an HTML attribute (stops quotes or < from breaking the page)
const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// Rounds to one decimal place to keep the SVG text short
const r1 = (n) => Math.round(n * 10) / 10;

// Style 1: soft stacked color fields (2–3 rounded blocks on a dark ground)
function colorFields(rand, p) {
  let out = `<rect width="300" height="380" fill="${p[0]}"/>`;  // background
  const n = 2 + Math.floor(rand() * 2);                          // 2 or 3 blocks
  let y = 22;                                                    // top margin
  const h = (380 - 44 - (n - 1) * 14) / n;                       // block height that fills the canvas
  for (let i = 0; i < n; i++) {
    const hh = h * (0.8 + rand() * 0.4);                         // vary each block's height a little
    out += `<rect x="24" y="${r1(y)}" width="252" height="${r1(Math.min(hh, 358 - y))}" rx="6" fill="${p[1 + ((i + Math.floor(rand() * 3)) % 4)]}" opacity="${r1(0.82 + rand() * 0.18)}"/>`;
    y += hh + 14;                                                // move down for the next block
  }
  return out;
}

// Style 2: squares set inside squares, dropped toward the bottom edge
function nestedSquares(rand, p) {
  let out = `<rect width="300" height="380" fill="${p[4]}"/>`;  // background
  let size = 260;                                                // outermost square
  let x = 20;
  let y = 60;
  const order = [0, 1, 2, 3].sort(() => rand() - 0.5);           // shuffle which color goes where
  for (let i = 0; i < 4; i++) {
    out += `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(size)}" height="${r1(size)}" fill="${p[order[i]]}"/>`;
    const next = size * (0.62 + rand() * 0.1);                   // next square is ~65% the size
    x += (size - next) / 2;                                      // centered horizontally
    y += (size - next) * 0.72;                                   // but sitting low
    size = next;
  }
  return out;
}

// Style 3: circles and angled bars on an open ground
function constructivist(rand, p) {
  let out = `<rect width="300" height="380" fill="${p[4]}"/>`;  // background
  out += `<circle cx="${r1(90 + rand() * 120)}" cy="${r1(110 + rand() * 80)}" r="${r1(60 + rand() * 40)}" fill="${p[1]}"/>`; // big circle
  const bars = 3 + Math.floor(rand() * 3);                       // 3 to 5 bars
  for (let i = 0; i < bars; i++) {
    const w = 120 + rand() * 160;                                // bar length
    const h = 8 + rand() * 26;                                   // bar thickness
    const angle = -30 + rand() * 60;                             // tilt between -30° and 30°
    out += `<rect x="${r1(rand() * 140)}" y="${r1(140 + rand() * 200)}" width="${r1(w)}" height="${r1(h)}" fill="${p[[0, 2, 3][i % 3]]}" transform="rotate(${r1(angle)} 150 230)"/>`;
  }
  out += `<circle cx="${r1(40 + rand() * 220)}" cy="${r1(260 + rand() * 90)}" r="${r1(10 + rand() * 18)}" fill="${p[0]}"/>`; // small dot
  return out;
}

const STYLES = [colorFields, nestedSquares, constructivist];

// Returns the <svg> markup for an artwork. Views call this as artwork(lot.Artwork_ID, lot.Title).
function artwork(id, title = 'Artwork') {
  const seed = Number(id) || 1;                                  // the Artwork_ID drives everything
  const rand = rng(seed);
  const palette = PALETTES[seed % PALETTES.length];              // pick a palette from the ID
  const body = STYLES[Math.floor(seed / PALETTES.length) % STYLES.length](rand, palette); // pick a style
  // aria-label describes the image for screen readers
  return `<svg class="canvas-art" viewBox="0 0 300 380" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Abstract placeholder image for ${escapeAttr(title)}">${body}</svg>`;
}

module.exports = { artwork };