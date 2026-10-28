/*
 * routes/index.js: the "map" of the site. Each line says:
 *   router.<HTTP method>('<URL pattern>', [gatekeeper middleware...], <controller function>)
 *
 * GET  = the browser is asking to see a page.
 * POST = the browser is submitting a form (it changes data).
 * ":id" in a URL is a placeholder; the controller reads it as req.params.id
 */
const express = require('express');
// Gatekeepers: requireLogin bounces logged-out visitors to /login; requireAdmin allows only Admin accounts
const { requireLogin, requireAdmin } = require('../middleware/auth');
// Controllers: each one handles a group of related pages
const auction = require('../controllers/auctionController');          // home page, lot page, bidding, watchlist
const auth = require('../controllers/authController');                // login, register, logout
const accountCtrl = require('../controllers/accountController');      // "My account" page
const exhibitions = require('../controllers/exhibitionController');   // exhibitions page
const admin = require('../controllers/adminController');              // admin overview + manual session close
const adminCatalog = require('../controllers/adminCatalogController'); // create sessions, artworks, lots
const adminInvoices = require('../controllers/adminInvoiceController'); // invoices, payments, shipping

// A Router is a mini-app that just holds routes; server.js plugs it in with app.use(routes)
const router = express.Router();

// ---- Public auction pages ----
router.get('/', auction.home);                                        // home: open + upcoming sessions
router.get('/lots/:id', auction.showLot);                             // one lot with its bid history
router.post('/lots/:id/bids', requireLogin, auction.placeBid);        // submit a bid (must be logged in)
router.post('/lots/:id/watch', requireLogin, auction.toggleWatch);    // add/remove from watchlist

router.get('/exhibitions', exhibitions.list);                         // gallery exhibitions

// ---- Accounts ----
router.get('/login', auth.showLogin);        // show the login form
router.post('/login', auth.login);           // check email + password
router.get('/register', auth.showRegister);  // show the sign-up form
router.post('/register', auth.register);     // create the account
router.post('/logout', auth.logout);         // end the session

router.get('/account', requireLogin, accountCtrl.show); // my bids, invoices, watchlist, notifications

// ---- Admin ----
router.get('/admin', requireAdmin, admin.dashboard);                      // overview
router.post('/admin/sessions/:id/close', requireAdmin, admin.closeSession); // close a session by hand

// Sessions, artworks and lots
router.get('/admin/catalog', requireAdmin, adminCatalog.show);                   // the three forms + session list
router.post('/admin/sessions', requireAdmin, adminCatalog.createSession);        // new AUCTIONSESSION row
router.post('/admin/artworks', requireAdmin, adminCatalog.createArtwork);        // new ARTWORK row
router.post('/admin/lots', requireAdmin, adminCatalog.createLot);                // new AUCTIONLISTING row
router.post('/admin/lots/:id/withdraw', requireAdmin, adminCatalog.withdrawLot); // set a lot to Cancelled

// Invoices, payments and shipping
router.get('/admin/invoices', requireAdmin, adminInvoices.list);                                    // invoice list
router.get('/admin/invoices/:id', requireAdmin, adminInvoices.show);                                // one invoice
router.post('/admin/invoices/:id/payments', requireAdmin, adminInvoices.recordPayment);             // new PAYMENT row
router.post('/admin/invoices/:id/shipments', requireAdmin, adminInvoices.createShipment);           // new SHIPPING row
router.post('/admin/invoices/:id/shipments/:shippingId', requireAdmin, adminInvoices.updateShipment); // change its status

// Hand the finished map to server.js
module.exports = router;
