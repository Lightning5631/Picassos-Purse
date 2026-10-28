/*
 * jobs/autoClose.js: background job (no web page involved).
 *
 * Every minute (by default) the server
 *   1. settles any auction session whose end time has passed
 *   2. marks unpaid invoices past their due date as Overdue and sends a reminder
 * It also runs once right after the server starts, so anything that ended while
 * the server was off gets settled immediately.
 *
 * Set AUTO_CLOSE_SECONDS in .env to change how often it runs (0 turns it off).
 * server.js calls start() once the server is listening.
 */
const sessions = require('../models/sessionModel');   // getSessionsToSettle + closeSession
const invoices = require('../models/invoiceModel');   // markOverdue
const { nowSql } = require('../lib/format');

// true while a run is in progress, so two runs never overlap
let running = false;

// One pass of the job
async function runOnce() {
  if (running) return; // skip if the previous run is still going
  running = true;
  try {
    const now = nowSql();
    // 1. Close every session that has ended but still has Active lots.
    //    Each session is settled separately, so one failure doesn't stop the others.
    for (const s of await sessions.getSessionsToSettle(now)) {
      try {
        const r = await sessions.closeSession(s.Session_ID, now); // same function as the admin button
        console.log(`[auto-close] ${r.name} (session ${s.Session_ID}): ${r.sold} sold, ${r.unsold} unsold, ${r.invoices} invoices`);
      } catch (err) {
        console.error(`[auto-close] session ${s.Session_ID} failed: ${err.message}`);
      }
    }
    // 2. Flag overdue invoices
    const overdue = await invoices.markOverdue(now);
    if (overdue.length) console.log(`[auto-close] marked overdue: invoice ${overdue.join(', ')}`);
  } catch (err) {
    // e.g. the database is unreachable; log it and try again next time
    console.error(`[auto-close] ${err.message}`);
  } finally {
    running = false; // always unlock, even after an error
  }
}

// Starts the repeating timer
function start() {
  const seconds = Number(process.env.AUTO_CLOSE_SECONDS ?? 60); // ?? = use 60 if the setting is missing
  if (!seconds) {
    console.log('[auto-close] off (AUTO_CLOSE_SECONDS=0)');
    return;
  }
  runOnce();                                            // run right away...
  const timer = setInterval(runOnce, seconds * 1000);   // ...then every N seconds (setInterval uses milliseconds)
  timer.unref(); // don't keep the process alive just for this
  console.log(`[auto-close] checking every ${seconds}s`);
}

module.exports = { start, runOnce };
