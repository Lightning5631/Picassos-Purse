/*
 * server.js: the entry point. `npm start` / `npm run dev` runs this file.
 *
 * How a request travels through the app (MVC):
 *   1. The browser asks for a URL, e.g. GET /lots/701
 *   2. Express runs the "middleware" below in order (static files, form parsing, sessions, shared values)
 *   3. src/routes/index.js matches the URL to a CONTROLLER function
 *   4. The controller asks one or more MODELS (src/models) for data; models run the SQL on Aiven
 *   5. The controller hands that data to a VIEW (src/views/*.ejs), which becomes the HTML page sent back
 */

// Auction times in the database are Eastern wall-clock times, so make Node's clock Eastern too.
// (Must happen before anything reads the time.)
process.env.TZ = process.env.TZ || 'America/New_York';
// Load the settings in .env (DATABASE_URL, SESSION_SECRET, ...) into process.env
require('dotenv').config();

// ---- Libraries ----
const path = require('path');                     // builds file paths that work on Windows and Linux
const crypto = require('crypto');                 // Node's built-in crypto, used for a random session secret
const express = require('express');               // the web framework
const session = require('express-session');       // remembers who is logged in between requests

// ---- Our own modules ----
const db = require('./src/config/db');            // the MySQL connection pool to Aiven
const routes = require('./src/routes');           // URL -> controller map
const format = require('./src/lib/format');       // money/date helpers, shared with the views
const { artwork } = require('./src/lib/art');     // draws the placeholder painting for an artwork
const autoClose = require('./src/jobs/autoClose'); // background job that closes ended sessions

// Create the Express application
const app = express();

// Views are EJS templates stored in src/views
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'src', 'views'));
app.set('trust proxy', 1); // needed for secure cookies behind a host like Render

// Serve everything in /public as-is (e.g. /css/style.css)
app.use(express.static(path.join(__dirname, 'public')));
// Turn submitted HTML form data into req.body (e.g. req.body.amount)
app.use(express.urlencoded({ extended: false }));
// Sessions: gives each browser a cookie, and stores data for it on the server (req.session)
app.use(
  session({
    // Secret used to sign the cookie so it can't be forged. Set SESSION_SECRET in .env for production;
    // otherwise a random one is made at startup (which logs everyone out on each restart).
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,             // don't re-save sessions that didn't change
    saveUninitialized: false,  // don't create a session until something is stored in it
    cookie: {
      httpOnly: true,                                  // page JavaScript can't read the cookie
      sameSite: 'lax',                                 // other sites can't submit our forms with it
      secure: process.env.NODE_ENV === 'production',   // HTTPS-only cookie when deployed
      maxAge: 1000 * 60 * 60 * 8,                      // stay logged in for 8 hours
    },
  })
);

// Values every page can use: the logged-in user, a one-time message, and helpers.
// res.locals.* are automatically available inside every EJS view.
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;    // who is logged in (null if nobody)
  res.locals.flash = req.session.flash || null;  // a message saved by the previous request ("Bid placed")
  delete req.session.flash;                      // ...shown once, then forgotten
  res.locals.fmt = format;                       // so views can call fmt.money(), fmt.date(), ...
  res.locals.artwork = artwork;                  // so views can draw artwork images
  res.locals.currentPath = req.path;             // so the nav can underline the current page
  next();                                        // continue to the next middleware / route
});

// Quick check that the Aiven connection works: visit /test-db
app.get('/test-db', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT 1 + 2 AS Solution'); // trivial query to prove we can talk to MySQL
    res.send(`Database connected successfully! 1 + 2 = ${rows[0].Solution}`);
  } catch (error) {
    console.error(error); // full error in the terminal
    res.status(500).send('Database connection failed: ' + error.message);
  }
});

// All the real pages (see src/routes/index.js)
app.use(routes);

// No route matched: show a 404 page
app.use((req, res) => {
  res.status(404).render('error', { title: 'Page not found', message: 'There is no page at this address.' });
});

// Something threw an error: log it and show an error page.
// (Express 5 sends errors from async controllers here automatically.)
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('error', {
    title: 'Something went wrong',
    // Hide technical details from visitors once deployed; show them while developing
    message: process.env.NODE_ENV === 'production' ? 'The server hit an error. Try again in a moment.' : err.message,
  });
});

// Start listening for requests (hosts like Render tell us the port through PORT)
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Picasso's Purse running on http://localhost:${PORT}`);
  autoClose.start(); // settles ended sessions and flags overdue invoices
});
