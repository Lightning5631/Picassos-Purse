// The database has no artwork images, so each artwork gets its own abstract
// "painting" drawn as SVG. The drawing is seeded by the Artwork_ID, so the same
// artwork always looks the same everywhere on the site.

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

function rng(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const r1 = (n) => Math.round(n * 10) / 10;

function colorFields(rand, p) {
  // Soft stacked color fields
  let out = `<rect width="300" height="380" fill="${p[0]}"/>`;
  const n = 2 + Math.floor(rand() * 2);
  let y = 22;
  const h = (380 - 44 - (n - 1) * 14) / n;
  for (let i = 0; i < n; i++) {
    const hh = h * (0.8 + rand() * 0.4);
    out += `<rect x="24" y="${r1(y)}" width="252" height="${r1(Math.min(hh, 358 - y))}" rx="6" fill="${p[1 + ((i + Math.floor(rand() * 3)) % 4)]}" opacity="${r1(0.82 + rand() * 0.18)}"/>`;
    y += hh + 14;
  }
  return out;
}

function nestedSquares(rand, p) {
  // Squares set inside squares, dropped toward the bottom edge
  let out = `<rect width="300" height="380" fill="${p[4]}"/>`;
  let size = 260;
  let x = 20;
  let y = 60;
  const order = [0, 1, 2, 3].sort(() => rand() - 0.5);
  for (let i = 0; i < 4; i++) {
    out += `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(size)}" height="${r1(size)}" fill="${p[order[i]]}"/>`;
    const next = size * (0.62 + rand() * 0.1);
    x += (size - next) / 2;
    y += (size - next) * 0.72;
    size = next;
  }
  return out;
}

function constructivist(rand, p) {
  // Circles and bars on an open ground
  let out = `<rect width="300" height="380" fill="${p[4]}"/>`;
  out += `<circle cx="${r1(90 + rand() * 120)}" cy="${r1(110 + rand() * 80)}" r="${r1(60 + rand() * 40)}" fill="${p[1]}"/>`;
  const bars = 3 + Math.floor(rand() * 3);
  for (let i = 0; i < bars; i++) {
    const w = 120 + rand() * 160;
    const h = 8 + rand() * 26;
    const angle = -30 + rand() * 60;
    out += `<rect x="${r1(rand() * 140)}" y="${r1(140 + rand() * 200)}" width="${r1(w)}" height="${r1(h)}" fill="${p[[0, 2, 3][i % 3]]}" transform="rotate(${r1(angle)} 150 230)"/>`;
  }
  out += `<circle cx="${r1(40 + rand() * 220)}" cy="${r1(260 + rand() * 90)}" r="${r1(10 + rand() * 18)}" fill="${p[0]}"/>`;
  return out;
}

const STYLES = [colorFields, nestedSquares, constructivist];

function artwork(id, title = 'Artwork') {
  const seed = Number(id) || 1;
  const rand = rng(seed);
  const palette = PALETTES[seed % PALETTES.length];
  const body = STYLES[Math.floor(seed / PALETTES.length) % STYLES.length](rand, palette);
  return `<svg class="canvas-art" viewBox="0 0 300 380" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Abstract placeholder image for ${escapeAttr(title)}">${body}</svg>`;
}

module.exports = { artwork };
