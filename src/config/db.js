/*
 * config/db.js: the connection to the MySQL database on Aiven.
 * Every model does `const db = require('../config/db')` and then `await db.query(sql, values)`.
 */
const fs = require('fs');        // read the ca.pem certificate file
const path = require('path');    // build its path
const mysql = require('mysql2'); // the MySQL driver for Node
require('dotenv').config();      // load DATABASE_URL from .env

// DATABASE_URL looks like mysql://user:password@host:port/database. URL splits it into parts.
const url = new URL(process.env.DATABASE_URL);

// A POOL keeps a few connections open and reuses them, instead of connecting to Aiven on every query
const pool = mysql.createPool({
  host: url.hostname,
  port: Number(url.port),
  user: decodeURIComponent(url.username),     // decode in case the name/password contain special characters
  password: decodeURIComponent(url.password),
  database: url.pathname.slice(1),            // "/defaultdb" -> "defaultdb"
  ssl: { ca: fs.readFileSync(path.join(__dirname, '../../ca.pem')) }, // encrypted connection; ca.pem proves it's really Aiven
  connectionLimit: 5,                         // at most 5 connections at once
  dateStrings: true                           // return DATETIME columns as text ("2026-11-20 10:00:00"), not Date objects
});

// .promise() lets the rest of the app use async/await instead of callbacks
module.exports = pool.promise();
