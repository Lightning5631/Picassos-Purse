// Background job: every minute (by default) the server
//   1. settles any auction session whose end time has passed
//   2. marks unpaid invoices past their due date as Overdue and sends a reminder
// It also runs once right after the server starts, so anything that ended while
// the server was off gets settled immediately.
//
// Set AUTO_CLOSE_SECONDS in .env to change how often it runs (0 turns it off).
const sessions = require('../models/sessionModel');
const invoices = require('../models/invoiceModel');
const { nowSql } = require('../lib/format');

let running = false;

async function runOnce() {
  if (running) return; // skip if the previous run is still going
  running = true;
  try {
    const now = nowSql();
    for (const s of await sessions.getSessionsToSettle(now)) {
      try {
        const r = await sessions.closeSession(s.Session_ID, now);
        console.log(`[auto-close] ${r.name} (session ${s.Session_ID}): ${r.sold} sold, ${r.unsold} unsold, ${r.invoices} invoices`);
      } catch (err) {
        console.error(`[auto-close] session ${s.Session_ID} failed: ${err.message}`);
      }
    }
    const overdue = await invoices.markOverdue(now);
    if (overdue.length) console.log(`[auto-close] marked overdue: invoice ${overdue.join(', ')}`);
  } catch (err) {
    console.error(`[auto-close] ${err.message}`);
  } finally {
    running = false;
  }
}

function start() {
  const seconds = Number(process.env.AUTO_CLOSE_SECONDS ?? 60);
  if (!seconds) {
    console.log('[auto-close] off (AUTO_CLOSE_SECONDS=0)');
    return;
  }
  runOnce();
  const timer = setInterval(runOnce, seconds * 1000);
  timer.unref(); // don't keep the process alive just for this
  console.log(`[auto-close] checking every ${seconds}s`);
}

module.exports = { start, runOnce };
