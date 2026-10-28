const bcrypt = require('bcryptjs');
const users = require('../models/userModel');

const regenerate = (req) => new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));

function sessionUser(u) {
  return { id: u.User_ID, email: u.Email, firstName: u.First_Name, lastName: u.Last_Name, role: u.User_Role, status: u.Account_Status };
}

function showLogin(req, res) {
  res.render('login', { title: 'Log in', email: '' });
}

async function login(req, res) {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = email ? await users.findByEmail(email) : null;
  const ok = user ? await bcrypt.compare(password, user.Password_Hash) : false;

  if (!ok) {
    res.locals.flash = { type: 'error', text: 'That email and password don’t match an account.' };
    return res.status(401).render('login', { title: 'Log in', email });
  }
  if (user.Account_Status === 'Suspended') {
    res.locals.flash = { type: 'error', text: 'This account is suspended. Contact the gallery to restore it.' };
    return res.status(403).render('login', { title: 'Log in', email });
  }

  const returnTo = req.session.returnTo || '/';
  await regenerate(req); // new session id after login
  req.session.user = sessionUser(user);
  req.session.flash = { type: 'success', text: `Welcome back, ${user.First_Name}.` };
  res.redirect(returnTo);
}

function showRegister(req, res) {
  res.render('register', { title: 'Create an account', form: { role: 'Buyer' } });
}

async function register(req, res) {
  const form = {
    firstName: String(req.body.firstName || '').trim(),
    lastName: String(req.body.lastName || '').trim(),
    email: String(req.body.email || '').trim().toLowerCase(),
    role: req.body.role === 'Seller' ? 'Seller' : 'Buyer',
  };
  const password = String(req.body.password || '');

  let problem = null;
  if (!form.firstName || !form.lastName) problem = 'Enter your first and last name.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) problem = 'Enter a valid email address.';
  else if (password.length < 8) problem = 'Use a password with at least 8 characters.';
  else if (await users.findByEmail(form.email)) problem = 'An account with that email already exists. Log in instead.';

  if (problem) {
    res.locals.flash = { type: 'error', text: problem };
    return res.status(400).render('register', { title: 'Create an account', form });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const id = await users.create({ ...form, passwordHash });
  await regenerate(req);
  req.session.user = { id, email: form.email, firstName: form.firstName, lastName: form.lastName, role: form.role, status: 'Active' };
  req.session.flash = { type: 'success', text: `Account created. Welcome, ${form.firstName}.` };
  res.redirect('/');
}

function logout(req, res) {
  req.session.destroy(() => res.redirect('/'));
}

module.exports = { showLogin, login, showRegister, register, logout };
