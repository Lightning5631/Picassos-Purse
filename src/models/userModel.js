const db = require('../config/db');

async function findByEmail(email) {
  const [rows] = await db.query(
    `SELECT User_ID, Email, Password_Hash, First_Name, Last_Name, User_Role, Account_Status
       FROM \`USER\` WHERE Email = ?`,
    [email]
  );
  return rows[0] || null;
}

async function create({ email, passwordHash, firstName, lastName, role }) {
  const [result] = await db.query(
    `INSERT INTO \`USER\` (Email, Password_Hash, First_Name, Last_Name, Phone, User_Role, Account_Status, Location_ID)
     VALUES (?, ?, ?, ?, NULL, ?, 'Active', NULL)`,
    [email, passwordHash, firstName, lastName, role]
  );
  return result.insertId;
}

module.exports = { findByEmail, create };
