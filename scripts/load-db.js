/*
 * Picasso's Purse database loader
 *
 * Rebuilds the whole database on Aiven (or any MySQL 8 server in DATABASE_URL):
 *   1. drops the existing views and tables
 *   2. runs every CREATE TABLE script in numeric order
 *   3. runs every INSERT script in numeric order
 *   4. creates the views
 *   5. (optional, --security) creates the roles/users and grants permissions
 *   6. adds three demo login accounts (skip with --no-demo)
 *
 * Usage (from the project folder in the VS Code terminal):
 *   npm run load-db                    asks you to confirm, then rebuilds
 *   npm run load-db -- --dry-run       shows what would run, touches nothing
 *   npm run load-db -- --security      also runs the role/user/permission scripts
 *   npm run load-db -- --yes           skips the confirmation question
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const WITH_SECURITY = args.has('--security');
const WITH_DEMO = !args.has('--no-demo');
const SKIP_CONFIRM = args.has('--yes');

const DB_DIR = path.join(__dirname, '..', 'database');
const CREATE_DIR = path.join(DB_DIR, 'PicassosPurse_CreateTables');
const INSERT_DIR = path.join(DB_DIR, 'PicassosPurse_Inserts', 'PicassosPurse_Inserts');
const SECURITY_DIR = path.join(DB_DIR, 'PicassosPurse_SecurityDeliverables');

const DEMO_PASSWORD = 'PicassoDemo1!';
const DEMO_ACCOUNTS = [
  { email: 'admin@picassospurse.demo', first: 'Gallery', last: 'Admin', role: 'Admin' },
  { email: 'buyer@picassospurse.demo', first: 'Demo', last: 'Buyer', role: 'Buyer' },
  { email: 'seller@picassospurse.demo', first: 'Demo', last: 'Seller', role: 'Seller' },
];

// "10.Something.sql" must run after "9.Something.sql", so sort by the leading number
function sqlFilesIn(dir) {
  return fs.readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.sql'))
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
    .map((f) => path.join(dir, f));
}

function findSecurityFile(keyword) {
  const file = fs.readdirSync(SECURITY_DIR).find((f) => f.includes(keyword) && f.endsWith('.sql'));
  if (!file) throw new Error(`No security script containing "${keyword}" in ${SECURITY_DIR}`);
  return path.join(SECURITY_DIR, file);
}

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (answer) => { rl.close(); resolve(answer.trim()); }));
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is missing from .env');
  }
  const url = new URL(process.env.DATABASE_URL);
  const database = url.pathname.slice(1);

  const createFiles = sqlFilesIn(CREATE_DIR);
  const insertFiles = sqlFilesIn(INSERT_DIR);
  const viewsFile = findSecurityFile('UserViews');
  const groupsFile = findSecurityFile('UserGroupCreation');
  const permsFile = findSecurityFile('UserGroupPermissions');

  const tables = createFiles.map((f) => read(f).match(/CREATE TABLE\s+`?(\w+)`?/i)[1]);
  const views = [...read(viewsFile).matchAll(/VIEW\s+`?(\w+)`?\s+AS/gi)].map((m) => m[1]);

  const steps = [
    ...createFiles.map((f) => ({ label: 'create', file: f })),
    ...insertFiles.map((f) => ({ label: 'insert', file: f })),
    { label: 'views', file: viewsFile },
    ...(WITH_SECURITY ? [{ label: 'security', file: groupsFile }, { label: 'security', file: permsFile }] : []),
  ];

  console.log(`\nTarget: ${url.hostname}:${url.port} / database "${database}" as ${decodeURIComponent(url.username)}`);
  console.log(`Will drop ${views.length} views and ${tables.length} tables, then run ${steps.length} scripts:`);
  for (const s of steps) console.log(`  [${s.label}] ${path.relative(DB_DIR, s.file)}`);
  if (WITH_DEMO) console.log(`  [demo] add ${DEMO_ACCOUNTS.length} demo accounts (password: ${DEMO_PASSWORD})`);

  if (DRY_RUN) {
    console.log('\nDry run only. Nothing was changed.');
    return;
  }

  if (!SKIP_CONFIRM) {
    const answer = await ask(`\nThis deletes all data in "${database}". Type the database name to continue: `);
    if (answer !== database) {
      console.log('Cancelled. Nothing was changed.');
      return;
    }
  }

  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    ssl: { ca: fs.readFileSync(path.join(__dirname, '..', 'ca.pem')) },
    multipleStatements: true,
  });

  try {
    console.log('\nDropping old objects...');
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const v of views) await conn.query(`DROP VIEW IF EXISTS \`${v}\``);
    for (const t of [...tables].reverse()) await conn.query(`DROP TABLE IF EXISTS \`${t}\``);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');

    for (const step of steps) {
      const name = path.relative(DB_DIR, step.file);
      try {
        await conn.query(read(step.file));
        console.log(`  ok   ${name}`);
      } catch (err) {
        console.error(`  FAIL ${name}\n       ${err.message}`);
        if (step.label !== 'security') throw new Error(`Stopped at ${name}. Fix the error above and run again.`);
        console.error('       (security scripts need admin rights; the app still works without them)');
      }
    }

    if (WITH_DEMO) {
      const bcrypt = require('bcryptjs');
      const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
      const [[buyerHome]] = await conn.query('SELECT MIN(Location_ID) AS id FROM LOCATION');
      for (const a of DEMO_ACCOUNTS) {
        await conn.query(
          'INSERT INTO `USER` (Email, Password_Hash, First_Name, Last_Name, Phone, User_Role, Account_Status, Location_ID) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
          [a.email, hash, a.first, a.last, a.role, 'Active', buyerHome.id]
        );
      }
      console.log(`  ok   demo accounts: ${DEMO_ACCOUNTS.map((a) => a.email).join(', ')}`);
    }

    console.log('\nRow counts:');
    for (const t of tables) {
      const [[row]] = await conn.query(`SELECT COUNT(*) AS n FROM \`${t}\``);
      console.log(`  ${t.padEnd(18)} ${row.n}`);
    }
    console.log('\nDone. Start the site with: npm start');
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`\n${err.message}`);
  process.exit(1);
});
