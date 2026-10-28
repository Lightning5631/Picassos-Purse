/*
 * models/userModel.js: reading and creating USER rows (used by login and register).
 * USER is written in backticks because USER is also a MySQL keyword.
 */
const db = require('../config/db');

// Looks up an account by email (emails are UNIQUE in the USER table). Returns null if not found.
// Password_Hash is included so the login controller can check the password with bcrypt.
async function findByEmail(email) {
  const [rows] = await db.query(
    `SELECT User_ID, Email, Password_Hash, First_Name, Last_Name, User_Role, Account_Status
       FROM \`USER\` WHERE Email = ?`,
    [email]
  );
  return rows[0] || null;
}

// Creates a new Active account. passwordHash is already bcrypt-hashed by the controller;
// the plain password is never stored. Phone and Location start empty (NULL).
// Returns the new User_ID that MySQL's AUTO_INCREMENT assigned.
async function create({ email, passwordHash, firstName, lastName, role }) {
  const [result] = await db.query(
    `INSERT INTO \`USER\` (Email, Password_Hash, First_Name, Last_Name, Phone, User_Role, Account_Status, Location_ID)
     VALUES (?, ?, ?, ?, NULL, ?, 'Active', NULL)`,
    [email, passwordHash, firstName, lastName, role]
  );
  return result.insertId;
}

module.exports = { findByEmail, create };
