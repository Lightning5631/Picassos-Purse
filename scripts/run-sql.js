/*
 * scripts/run-sql.js: runs a .sql file against the Aiven database and prints every result.
 * A replacement for MySQL Workbench when demonstrating query scripts (Pt8, Pt9).
 *
 * Usage (VS Code terminal, from the project folder):
 *   npm run pt9-test                            runs the Pt9 test data (function, trigger, procedure)
 *   npm run sql -- path/to/file.sql             runs any .sql file
 *   npm run sql -- path/to/file.sql --continue  keeps going after an error instead of stopping
 *
 * How it works: the file is split into statements at each line that ends with the current
 * delimiter (normally ";"). A "DELIMITER $$" line switches the delimiter, exactly like the mysql
 * command line and Workbench, so CREATE FUNCTION / TRIGGER / PROCEDURE bodies (which contain
 * semicolons) reach MySQL whole. Comment lines starting with "-- Q" or "-- ---------- Part" print
 * as headings so the output reads like the script. SELECT and CALL results print as tables;
 * INSERT, UPDATE, DELETE, ALTER, DROP and CREATE print how many rows they affected.
 * load-db.js reuses splitStatements() from this file to install the Pt9 scripts.
 */
require('dotenv').config();           // DATABASE_URL from .env
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const KEEP_GOING = args.includes('--continue');
const MAX_ROWS = 25; // longer results are cut off (the row count is still shown)

// Splits a script into [{ headings: [...], sql: '...' }], one entry per statement
function splitStatements(text) {
  const statements = [];
  let headings = [];
  let buffer = [];
  let delimiter = ';';                              // changed by "DELIMITER $$" lines
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' && buffer.length === 0) continue; // blank lines between statements
    const newDelimiter = /^DELIMITER\s+(\S+)$/i.exec(trimmed);
    if (newDelimiter && buffer.length === 0) {      // a client command, not SQL: just switch delimiters
      delimiter = newDelimiter[1];
      continue;
    }
    if (trimmed.startsWith('--') && buffer.length === 0) {
      // Keep "-- Q12. ..." / "-- ---------- Part 3: ..." and the comment lines under it as the next heading
      if (/^--\s*(Q\d+\.|-+\s*Part\b)/.test(trimmed)) headings = [trimmed.replace(/^--\s*(-+\s*)?/, '').replace(/\s*-+$/, '')];
      else if (headings.length && trimmed !== '--') headings.push(trimmed.replace(/^--\s*/, ''));
      continue;
    }
    if (trimmed.startsWith('--')) continue;          // comments inside a statement aren't sent
    buffer.push(line);
    if (trimmed.endsWith(delimiter)) {                // the delimiter at the end of a line ends the statement
      const joined = buffer.join('\n').trim();
      const sql = joined.slice(0, joined.length - delimiter.length).trim();
      if (sql) statements.push({ headings, sql });
      headings = [];
      buffer = [];
    }
  }
  const rest = buffer.join('\n').trim();
  if (rest) statements.push({ headings, sql: rest });
  return statements;
}

// Prints one result: rows as a table, or how many rows a change affected
function printResult(firstLine, result) {
  if (Array.isArray(result) && result.some(Array.isArray)) {
    // A CALL returns one entry per SELECT inside the procedure, plus a status entry
    console.log(`> ${firstLine}`);
    for (const part of result) if (Array.isArray(part)) printRows(part);
  } else if (Array.isArray(result)) {
    console.log(`> ${firstLine}  (${result.length} row${result.length === 1 ? '' : 's'})`);
    printRows(result);
  } else {
    // INSERT / UPDATE / DELETE / ALTER / DROP / CREATE / SET / USE: print what changed
    console.log(`> ${firstLine}  (${result.affectedRows} row${result.affectedRows === 1 ? '' : 's'} affected)`);
  }
}

// Prints rows as a table (cut off after MAX_ROWS)
function printRows(rows) {
  if (rows.length) console.table(rows.slice(0, MAX_ROWS));
  else console.log('  (no rows)');
  if (rows.length > MAX_ROWS) console.log(`  ...${rows.length - MAX_ROWS} more rows not shown`);
}

async function main() {
  if (!file) throw new Error('Give the .sql file to run, e.g. npm run sql -- database/PicassosPurse_PSM/4.PicassosPurse_PSM_TestData.sql');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing from .env');
  const url = new URL(process.env.DATABASE_URL);

  const conn = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    ssl: { ca: fs.readFileSync(path.join(__dirname, '..', 'ca.pem')) },
    dateStrings: true, // show dates as "2026-11-20 10:00:00"
  });

  try {
    await runAll(conn, splitStatements(fs.readFileSync(file, 'utf8')), file);
  } finally {
    await conn.end();
  }
}

// Runs each statement in order and prints its result. conn = any connection with a mysql2-style query().
async function runAll(conn, statements, label) {
  console.log(`Running ${statements.length} statements from ${label}\n`);
  let failures = 0;
  {
    for (const { headings, sql } of statements) {
      if (headings.length) console.log(`\n=== ${headings.join(' ')}`);
      const firstLine = sql.split('\n')[0];
      try {
        const [result] = await conn.query(sql);
        printResult(firstLine, result);
      } catch (err) {
        failures++;
        console.error(`> ${firstLine}\n  ERROR ${err.code || ''}: ${err.message}`);
        if (!KEEP_GOING) throw new Error('Stopped at the error above (add --continue to keep going).');
      }
    }
    console.log(`\nDone: ${statements.length - failures} of ${statements.length} statements ran.`);
  }
  return failures;
}

// Run only when started from the command line (lets other scripts reuse splitStatements/runAll)
if (require.main === module) {
  main().catch((err) => {
    console.error(`\n${err.message}`);
    process.exit(1);
  });
}

module.exports = { splitStatements, runAll };
