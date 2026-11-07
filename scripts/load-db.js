/*
 * Picasso's Purse database loader
 *
 * Rebuilds the whole database on Aiven:
 *   1. drops the existing views and tables
 *   2. runs every CREATE TABLE script in numeric order
 *   3. runs every INSERT script in numeric order
 *   4. adds the CHECK constraints (SecurityDeliverables/4.PicassosPurse_SecurityConstraints.sql)
 *   5. creates the views
 *   6. installs the Pt9 function, trigger and stored procedure (database/PicassosPurse_PSM, scripts 1 to 3;
 *      the TestData script is NOT run here; run it with `npm run pt9-test`)
 *   7. (optional, --security) creates the roles/users and grants permissions
 *   8. adds three demo login accounts (skip with --no-demo)
 *
 * Usage (from the project folder in the VS Code terminal):
 *   npm run load-db                    asks you to confirm, then rebuilds
 *   npm run load-db -- --dry-run       shows what would run, touches nothing
 *   npm run load-db -- --security      also runs the role/user/permission scripts
 *   npm run load-db -- --yes           skips the confirmation question
 */
require('dotenv').config();           // read DATABASE_URL from .env
const fs = require('fs');             // read the .sql files
const path = require('path');         // build file paths
const readline = require('readline'); // ask the "type the database name" question
const { splitStatements } = require('./run-sql'); // splits scripts that use DELIMITER $$ (Pt9)

// ---- Command-line options (the words after `npm run load-db --`) ----
const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');          // just print the plan
const WITH_SECURITY = args.has('--security');   // also run roles/users/permissions
const WITH_DEMO = !args.has('--no-demo');       // add the demo logins unless told not to
const SKIP_CONFIRM = args.has('--yes');         // don't ask before deleting

// ---- Where the SQL scripts live (relative to this file) ----
const DB_DIR = path.join(__dirname, '..', 'database');
const CREATE_DIR = path.join(DB_DIR, 'PicassosPurse_CreateTables');
const INSERT_DIR = path.join(DB_DIR, 'PicassosPurse_Inserts', 'PicassosPurse_Inserts');
const SECURITY_DIR = path.join(DB_DIR, 'PicassosPurse_SecurityDeliverables');
const PSM_DIR = path.join(DB_DIR, 'PicassosPurse_PSM'); // Pt9: function, trigger, stored procedure

// Demo accounts with a known password, so you can log in during a demo.
// (The mock-data users have random password hashes nobody knows.)
const DEMO_PASSWORD = 'PicassoDemo1!';
const DEMO_ACCOUNTS = [
  { email: 'admin@picassospurse.demo', first: 'Gallery', last: 'Admin', role: 'Admin' },
  { email: 'buyer@picassospurse.demo', first: 'Demo', last: 'Buyer', role: 'Buyer' },
  { email: 'seller@picassospurse.demo', first: 'Demo', last: 'Seller', role: 'Seller' },
];

// Lists the .sql files in a folder in run order.
// "10.Something.sql" must run after "9.Something.sql", so sort by the leading number (not alphabetically)
function sqlFilesIn(dir) {
  return fs.readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.sql'))
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
    .map((f) => path.join(dir, f));
}

// Finds a security script by part of its name, e.g. "UserViews"
function findSecurityFile(keyword) {
  const file = fs.readdirSync(SECURITY_DIR).find((f) => f.includes(keyword) && f.endsWith('.sql'));
  if (!file) throw new Error(`No security script containing "${keyword}" in ${SECURITY_DIR}`);
  return path.join(SECURITY_DIR, file);
}

// Reads a file as text, dropping the invisible "byte order mark" some Windows editors add at the start
function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
}

// Runs one script. Scripts with "DELIMITER $$" (functions, triggers, procedures) are split into
// statements first, because DELIMITER is a client command MySQL itself doesn't understand.
async function runScript(conn, text) {
  if (!/^\s*DELIMITER\s/im.test(text)) return conn.query(text);   // plain scripts run in one go
  for (const { sql } of splitStatements(text)) await conn.query(sql);
}

// Asks a question in the terminal and returns what was typed
function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (answer) => { rl.close(); resolve(answer.trim()); }));
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is missing from .env');
  }
  // DATABASE_URL looks like mysql://user:password@host:port/database
  const url = new URL(process.env.DATABASE_URL);
  const database = url.pathname.slice(1); // "/defaultdb" -> "defaultdb"

  // Collect every script we'll run
  const createFiles = sqlFilesIn(CREATE_DIR);
  const insertFiles = sqlFilesIn(INSERT_DIR);
  const constraintsFile = findSecurityFile('SecurityConstraints'); // Pt7a CHECK constraints
  const viewsFile = findSecurityFile('UserViews');
  const groupsFile = findSecurityFile('UserGroupCreation');
  const permsFile = findSecurityFile('UserGroupPermissions');
  // Pt9 scripts 1-3 (the TestData script adds and removes demo rows, so it is run separately)
  const psmFiles = fs.existsSync(PSM_DIR) ? sqlFilesIn(PSM_DIR).filter((f) => !/TestData/i.test(f)) : [];

  // Read the table and view names out of the scripts themselves, so we know what to drop
  const tables = createFiles.map((f) => read(f).match(/CREATE TABLE\s+`?(\w+)`?/i)[1]);
  const views = [...read(viewsFile).matchAll(/VIEW\s+`?(\w+)`?\s+AS/gi)].map((m) => m[1]);

  // The run order: tables, then data, then CHECK constraints (they verify the data just loaded),
  // then views (views need the tables), then the Pt9 function/trigger/procedure (the trigger must
  // come AFTER the inserts: older sample bids are on lots that have since closed), then optional security
  const steps = [
    ...createFiles.map((f) => ({ label: 'create', file: f })),
    ...insertFiles.map((f) => ({ label: 'insert', file: f })),
    { label: 'constraints', file: constraintsFile },
    { label: 'views', file: viewsFile },
    ...psmFiles.map((f) => ({ label: 'pt9', file: f })),
    ...(WITH_SECURITY ? [{ label: 'security', file: groupsFile }, { label: 'security', file: permsFile }] : []),
  ];

  // Print the plan
  console.log(`\nTarget: ${url.hostname}:${url.port} / database "${database}" as ${decodeURIComponent(url.username)}`);
  console.log(`Will drop ${views.length} views and ${tables.length} tables, then run ${steps.length} scripts:`);
  for (const s of steps) console.log(`  [${s.label}] ${path.relative(DB_DIR, s.file)}`);
  if (WITH_DEMO) console.log(`  [demo] add ${DEMO_ACCOUNTS.length} demo accounts (password: ${DEMO_PASSWORD})`);

  if (DRY_RUN) {
    console.log('\nDry run only. Nothing was changed.');
    return;
  }

  // Safety check: make the user type the database name before deleting anything
  if (!SKIP_CONFIRM) {
    const answer = await ask(`\nThis deletes all data in "${database}". Type the database name to continue: `);
    if (answer !== database) {
      console.log('Cancelled. Nothing was changed.');
      return;
    }
  }

  // Open one connection to Aiven (loaded here so --dry-run works even without a connection)
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    ssl: { ca: fs.readFileSync(path.join(__dirname, '..', 'ca.pem')) }, // verify Aiven's certificate
    multipleStatements: true, // each .sql file contains many statements; run the whole file at once
  });

  try {
    // 1. Drop old views and tables. Foreign-key checks are paused so the drop order doesn't matter.
    console.log('\nDropping old objects...');
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const v of views) await conn.query(`DROP VIEW IF EXISTS \`${v}\``);
    for (const t of [...tables].reverse()) await conn.query(`DROP TABLE IF EXISTS \`${t}\``);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');

    // 2–7. Run each script in order
    for (const step of steps) {
      const name = path.relative(DB_DIR, step.file);
      try {
        await runScript(conn, read(step.file));
        console.log(`  ok   ${name}`);
      } catch (err) {
        console.error(`  FAIL ${name}\n       ${err.message}`);
        // A failed table/insert/view script stops everything; a failed security or Pt9 script is only a warning
        if (step.label === 'pt9') {
          console.error('       (the website still works without it; if the error mentions SUPER privilege or binary');
          console.error('        logging, turn on log_bin_trust_function_creators in the Aiven service settings)');
          continue;
        }
        if (step.label !== 'security') throw new Error(`Stopped at ${name}. Fix the error above and run again.`);
        console.error('       (security scripts need admin rights; the app still works without them)');
      }
    }

    // 8. Demo accounts: hash the demo password with bcrypt (never store plain passwords)
    if (WITH_DEMO) {
      const bcrypt = require('bcryptjs');
      const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
      const [[buyerHome]] = await conn.query('SELECT MIN(Location_ID) AS id FROM LOCATION'); // give them an address
      for (const a of DEMO_ACCOUNTS) {
        await conn.query(
          'INSERT INTO `USER` (Email, Password_Hash, First_Name, Last_Name, Phone, User_Role, Account_Status, Location_ID) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
          [a.email, hash, a.first, a.last, a.role, 'Active', buyerHome.id]
        );
      }
      console.log(`  ok   demo accounts: ${DEMO_ACCOUNTS.map((a) => a.email).join(', ')}`);
    }

    // Show how many rows each table ended up with, as a quick sanity check
    console.log('\nRow counts:');
    for (const t of tables) {
      const [[row]] = await conn.query(`SELECT COUNT(*) AS n FROM \`${t}\``);
      console.log(`  ${t.padEnd(18)} ${row.n}`);
    }
    console.log('\nDone. Start the site with: npm start');
  } finally {
    await conn.end(); // always close the connection, even after an error
  }
}

// Run it; print any error and exit with a failure code
main().catch((err) => {
  console.error(`\n${err.message}`);
  process.exit(1);
});
