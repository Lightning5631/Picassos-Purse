const express = require('express');
const { requireLogin, requireAdmin } = require('../middleware/auth');
const auction = require('../controllers/auctionController');
const auth = require('../controllers/authController');
const accountCtrl = require('../controllers/accountController');
const exhibitions = require('../controllers/exhibitionController');
const admin = require('../controllers/adminController');
const adminCatalog = require('../controllers/adminCatalogController');
const adminInvoices = require('../controllers/adminInvoiceController');

const router = express.Router();

router.get('/', auction.home);
router.get('/lots/:id', auction.showLot);
router.post('/lots/:id/bids', requireLogin, auction.placeBid);
router.post('/lots/:id/watch', requireLogin, auction.toggleWatch);

router.get('/exhibitions', exhibitions.list);

router.get('/login', auth.showLogin);
router.post('/login', auth.login);
router.get('/register', auth.showRegister);
router.post('/register', auth.register);
router.post('/logout', auth.logout);

router.get('/account', requireLogin, accountCtrl.show);

router.get('/admin', requireAdmin, admin.dashboard);
router.post('/admin/sessions/:id/close', requireAdmin, admin.closeSession);

// Sessions, artworks and lots
router.get('/admin/catalog', requireAdmin, adminCatalog.show);
router.post('/admin/sessions', requireAdmin, adminCatalog.createSession);
router.post('/admin/artworks', requireAdmin, adminCatalog.createArtwork);
router.post('/admin/lots', requireAdmin, adminCatalog.createLot);
router.post('/admin/lots/:id/withdraw', requireAdmin, adminCatalog.withdrawLot);

// Invoices, payments and shipping
router.get('/admin/invoices', requireAdmin, adminInvoices.list);
router.get('/admin/invoices/:id', requireAdmin, adminInvoices.show);
router.post('/admin/invoices/:id/payments', requireAdmin, adminInvoices.recordPayment);
router.post('/admin/invoices/:id/shipments', requireAdmin, adminInvoices.createShipment);
router.post('/admin/invoices/:id/shipments/:shippingId', requireAdmin, adminInvoices.updateShipment);

module.exports = router;
