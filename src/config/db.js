const fs = require('fs');
const path = require('path');
const mysql = require('mysql2');
require('dotenv').config();

const url = new URL(process.env.DATABASE_URL);

const pool = mysql.createPool({
  host: url.hostname,
  port: Number(url.port),
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  database: url.pathname.slice(1),
  ssl: { ca: fs.readFileSync(path.join(__dirname, '../../ca.pem')) },
  connectionLimit: 5,
  dateStrings: true
});

module.exports = pool.promise();