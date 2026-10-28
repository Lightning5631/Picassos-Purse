// Shared formatting and auction-rule helpers (used by models, controllers and views).
// Dates in the database are stored as local wall-clock times ("2026-11-20 10:00:00"),
// so everything here works in the server's local time zone (set in server.js).

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

function toDate(value) {
  if (value instanceof Date) return value;
  if (!value) return null;
  const s = String(value);
  return new Date(s.length <= 10 ? `${s}T00:00:00` : s.replace(' ', 'T'));
}

// Current local time in the format MySQL DATETIME columns use
function nowSql(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function addDays(sqlDate, days) {
  const d = toDate(sqlDate);
  d.setDate(d.getDate() + days);
  return nowSql(d);
}

function money(value) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  const cents = Math.round(n * 100) % 100 !== 0;
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 });
}

function date(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

function time(value) {
  const d = toDate(value);
  const h = d.getHours() % 12 || 12;
  return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

function dateTime(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${time(d)}`;
}

// "3 days 4 hrs", "5 hrs 12 min", "8 min", or "Closed"
function timeLeft(end, now = new Date()) {
  const ms = toDate(end) - toDate(now);
  if (ms <= 0) return 'Closed';
  const mins = Math.floor(ms / 60000);
  const days = Math.floor(mins / 1440);
  const hrs = Math.floor((mins % 1440) / 60);
  if (days > 0) return `${days} day${days === 1 ? '' : 's'} ${hrs} hr${hrs === 1 ? '' : 's'}`;
  if (hrs > 0) return `${hrs} hr${hrs === 1 ? '' : 's'} ${mins % 60} min`;
  return `${Math.max(mins, 1)} min`;
}

// Bid increments grow with the price, like a real auction house
function increment(amount) {
  const v = Number(amount);
  if (v < 1000) return 25;
  if (v < 5000) return 100;
  if (v < 20000) return 250;
  return 500;
}

function minNextBid(highBid, startingBid) {
  if (highBid === null || highBid === undefined) return Math.ceil(Number(startingBid));
  return Number(highBid) + increment(highBid);
}

// "Ardelia S." — bidders are shown by first name and last initial only
function bidderName(first, last) {
  return `${first} ${String(last || '').charAt(0)}.`;
}

// <input type="datetime-local"> sends "2026-11-20T10:00"; MySQL wants "2026-11-20 10:00:00"
function fromDateTimeInput(value) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?$/.exec(String(value || ''));
  return m ? `${m[1]} ${m[2]}${m[3] || ':00'}` : null;
}

function toDateTimeInput(sqlDate) {
  return nowSql(toDate(sqlDate)).slice(0, 16).replace(' ', 'T');
}

module.exports = { fromDateTimeInput, toDateTimeInput, toDate, nowSql, addDays, money, date, time, dateTime, timeLeft, increment, minNextBid, bidderName };
