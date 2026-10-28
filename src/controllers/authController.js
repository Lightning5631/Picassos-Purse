/*
 * controllers/authController.js: login, register and logout.
 *
 * Passwords: the USER table stores only a bcrypt HASH (Password_Hash), never the password itself.
 * bcrypt.compare() hashes what was typed and checks it against the stored hash.
 */
const bcrypt = require('bcryptjs');
const users = require('../models/userModel');

// Gives the browser a brand-new session ID after login (prevents "session fixation" attacks).
// express-session uses callbacks; this wraps it in a Promise so we can `await` it.
const regenerate = (req) => new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));

// The small bundle of user info kept in the session while logged in (no password hash!)
function sessionUser(u) {
  return { id: u.User_ID, email: u.Email, firstName: u.First_Name, lastName: u.Last_Name, role: u.User_Role, status: u.Account_Status };
}

// GET /login
function showLogin(req, res) {
  res.render('login', { title: 'Log in', email: '' });
}

// POST /login
async function login(req, res) {
  const email = String(req.body.email || '').trim().toLowerCase(); // emails compared in lowercase
  const password = String(req.body.password || '');
  const user = email ? await users.findByEmail(email) : null;
  const ok = user ? await bcrypt.compare(password, user.Password_Hash) : false;

  // Same message whether the email or the password was wrong, so attackers can't tell which emails exist
  if (!ok) {
    res.locals.flash = { type: 'error', text: 'That email and password don’t match an account.' };
    return res.status(401).render('login', { title: 'Log in', email }); // 401 = not authenticated
  }
  // Suspended accounts can't log in
  if (user.Account_Status === 'Suspended') {
    res.locals.flash = { type: 'error', text: 'This account is suspended. Contact the gallery to restore it.' };
    return res.status(403).render('login', { title: 'Log in', email });
  }

  const returnTo = req.session.returnTo || '/'; // the page they wanted before being sent to login
  await regenerate(req); // new session id after login
  req.session.user = sessionUser(user);         // from now on, every request knows who this is
  req.session.flash = { type: 'success', text: `Welcome back, ${user.First_Name}.` };
  res.redirect(returnTo);
}

// GET /register
function showRegister(req, res) {
  res.render('register', { title: 'Create an account', form: { role: 'Buyer' } }); // Buyer pre-selected
}

// POST /register
async function register(req, res) {
  // Clean up what was typed. Role can only be Buyer or Seller; nobody can sign themselves up as Admin.
  const form = {
    firstName: String(req.body.firstName || '').trim(),
    lastName: String(req.body.lastName || '').trim(),
    email: String(req.body.email || '').trim().toLowerCase(),
    role: req.body.role === 'Seller' ? 'Seller' : 'Buyer',
  };
  const password = String(req.body.password || '');

  // Check each rule in order; stop at the first problem
  let problem = null;
  if (!form.firstName || !form.lastName) problem = 'Enter your first and last name.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) problem = 'Enter a valid email address.'; // something@something.something
  else if (password.length < 8) problem = 'Use a password with at least 8 characters.';
  else if (await users.findByEmail(form.email)) problem = 'An account with that email already exists. Log in instead.';

  // Show the form again with the message and what they typed (except the password)
  if (problem) {
    res.locals.flash = { type: 'error', text: problem };
    return res.status(400).render('register', { title: 'Create an account', form });
  }

  // Hash the password (10 = cost factor: how slow/strong the hashing is), save the account, log them in
  const passwordHash = await bcrypt.hash(password, 10);
  const id = await users.create({ ...form, passwordHash });
  await regenerate(req);
  req.session.user = { id, email: form.email, firstName: form.firstName, lastName: form.lastName, role: form.role, status: 'Active' };
  req.session.flash = { type: 'success', text: `Account created. Welcome, ${form.firstName}.` };
  res.redirect('/');
}

// POST /logout: throw away the session, then go home
function logout(req, res) {
  req.session.destroy(() => res.redirect('/'));
}

module.exports = { showLogin, login, showRegister, register, logout };
