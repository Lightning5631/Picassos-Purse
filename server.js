// Auction times in the database are Eastern wall-clock times
process.env.TZ = process.env.TZ || 'America/New_York';
require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');

const db = require('./src/config/db');
const routes = require('./src/routes');
const format = require('./src/lib/format');
const { artwork } = require('./src/lib/art');
const autoClose = require('./src/jobs/autoClose');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'src', 'views'));
app.set('trust proxy', 1); // needed for secure cookies behind a host like Render

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 8,
    },
  })
);

// Values every page can use: the logged-in user, a one-time message, and helpers
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  res.locals.fmt = format;
  res.locals.artwork = artwork;
  res.locals.currentPath = req.path;
  next();
});

// Quick check that the Aiven connection works
app.get('/test-db', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT 1 + 2 AS Solution');
    res.send(`Database connected successfully! 1 + 2 = ${rows[0].Solution}`);
  } catch (error) {
    console.error(error);
    res.status(500).send('Database connection failed: ' + error.message);
  }
});

app.use(routes);

app.use((req, res) => {
  res.status(404).render('error', { title: 'Page not found', message: 'There is no page at this address.' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('error', {
    title: 'Something went wrong',
    message: process.env.NODE_ENV === 'production' ? 'The server hit an error. Try again in a moment.' : err.message,
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Picasso's Purse running on http://localhost:${PORT}`);
  autoClose.start(); // settles ended sessions and flags overdue invoices
});
