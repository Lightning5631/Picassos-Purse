/*
 * lib/format.js: shared formatting and auction-rule helpers (used by models, controllers and views).
 *
 * Dates in the database are stored as local wall-clock times ("2026-11-20 10:00:00"),
 * so everything here works in the server's local time zone (set to Eastern in server.js).
 * Because that format sorts alphabetically in time order, the rest of the code can compare
 * two date strings directly, e.g. `now >= lot.End_Time`.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Adds a leading zero: 7 -> "07"
const pad = (n) => String(n).padStart(2, '0');

// Turns a database date string into a JavaScript Date object
function toDate(value) {
  if (value instanceof Date) return value;  // already a Date
  if (!value) return null;                  // nothing to convert
  const s = String(value);
  // "2026-11-20" (date only) -> midnight that day; "2026-11-20 10:00:00" -> swap the space for "T" so JS reads it as local time
  return new Date(s.length <= 10 ? `${s}T00:00:00` : s.replace(' ', 'T'));
}

// Current local time in the format MySQL DATETIME columns use: "YYYY-MM-DD HH:MM:SS"
function nowSql(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// A database date plus N days, returned in database format (used for invoice due dates)
function addDays(sqlDate, days) {
  const d = toDate(sqlDate);
  d.setDate(d.getDate() + days);  // JS handles month/year rollover for us
  return nowSql(d);
}

// 6890 -> "$6,890"; 3094.1 -> "$3,094.10"; null -> "—"
function money(value) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);                                 // MySQL DECIMAL arrives as a string
  const cents = Math.round(n * 100) % 100 !== 0;           // does it have cents?
  // Show cents only when there are some
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 });
}

// "Nov 20, 2026"
function date(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

// "8:00 PM"
function time(value) {
  const d = toDate(value);
  const h = d.getHours() % 12 || 12;   // 0 -> 12, 13 -> 1, ...
  return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

// "Nov 20, 8:00 PM"
function dateTime(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${time(d)}`;
}

// How long until `end`: "3 days 4 hrs", "5 hrs 12 min", "8 min", or "Closed"
function timeLeft(end, now = new Date()) {
  const ms = toDate(end) - toDate(now);              // difference in milliseconds
  if (ms <= 0) return 'Closed';
  const mins = Math.floor(ms / 60000);               // total minutes left
  const days = Math.floor(mins / 1440);              // 1440 minutes in a day
  const hrs = Math.floor((mins % 1440) / 60);        // hours left over after whole days
  if (days > 0) return `${days} day${days === 1 ? '' : 's'} ${hrs} hr${hrs === 1 ? '' : 's'}`;
  if (hrs > 0) return `${hrs} hr${hrs === 1 ? '' : 's'} ${mins % 60} min`;
  return `${Math.max(mins, 1)} min`;                 // never show "0 min" while still open
}

// Bid increments grow with the price, like a real auction house:
// under $1,000 -> $25 steps, under $5,000 -> $100, under $20,000 -> $250, otherwise $500
function increment(amount) {
  const v = Number(amount);
  if (v < 1000) return 25;
  if (v < 5000) return 100;
  if (v < 20000) return 250;
  return 500;
}

// The lowest bid allowed right now:
//   no bids yet -> the opening bid (rounded up to whole dollars)
//   otherwise   -> current high bid + the increment for that price
function minNextBid(highBid, startingBid) {
  if (highBid === null || highBid === undefined) return Math.ceil(Number(startingBid));
  return Number(highBid) + increment(highBid);
}

// "Ardelia S.": bidders are shown by first name and last initial only (privacy)
function bidderName(first, last) {
  return `${first} ${String(last || '').charAt(0)}.`;
}

// <input type="datetime-local"> sends "2026-11-20T10:00"; MySQL wants "2026-11-20 10:00:00".
// Returns null if the text isn't in that shape (so bad input is rejected later).
function fromDateTimeInput(value) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?$/.exec(String(value || ''));
  return m ? `${m[1]} ${m[2]}${m[3] || ':00'}` : null;
}

// The reverse: database date -> value a datetime-local input can show
function toDateTimeInput(sqlDate) {
  return nowSql(toDate(sqlDate)).slice(0, 16).replace(' ', 'T');
}

module.exports = { fromDateTimeInput, toDateTimeInput, toDate, nowSql, addDays, money, date, time, dateTime, timeLeft, increment, minNextBid, bidderName };
