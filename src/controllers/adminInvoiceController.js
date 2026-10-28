/*
 * controllers/adminInvoiceController.js: the admin "Invoices and shipping" tab:
 * invoice list, invoice page, recording payments, creating and updating shipments.
 */
const invoices = require('../models/invoiceModel');
const { nowSql } = require('../lib/format');

// The filter buttons on the list page: URL value -> label
const FILTERS = { unpaid: 'Unpaid', 'to-ship': 'Paid, not yet delivered', all: 'All invoices' };

// GET /admin/invoices?show=unpaid|to-ship|all
async function list(req, res) {
  const filter = FILTERS[req.query.show] ? req.query.show : 'unpaid'; // unknown/missing -> Unpaid
  const rows = await invoices.listInvoices(filter);
  res.render('admin-invoices', { title: 'Invoices and shipping', rows, filter, FILTERS, now: nowSql() });
}

// Builds one invoice's page. `form` refills the inputs after an error.
async function render(req, res, invoiceId, { form = {}, status = 200 } = {}) {
  const [invoice, locations] = await Promise.all([invoices.getInvoice(invoiceId), invoices.getLocations()]);
  if (!invoice) return res.status(404).render('error', { title: 'Invoice not found', message: 'There is no invoice with that number.' });
  res.status(status).render('admin-invoice', {
    title: `Invoice #${invoice.Invoice_ID}`,
    invoice,
    locations,                               // "Deliver to" choices
    form,
    today: nowSql().slice(0, 10),            // default payment date
    methods: invoices.PAYMENT_METHODS,       // payment method choices
    carriers: invoices.CARRIERS,             // carrier choices
    nextStatuses: invoices.SHIPPING_NEXT,    // which shipping buttons to show
  });
}

// GET /admin/invoices/:id
const show = (req, res) => render(req, res, Number(req.params.id));

// Run an action; validation errors re-show the invoice page with the typed values kept.
// Success redirects back to the invoice with a green message.
async function attempt(req, res, invoiceId, action, successText) {
  try {
    const result = await action();
    req.session.flash = { type: 'success', text: successText(result) };
    res.redirect(`/admin/invoices/${invoiceId}`);
  } catch (err) {
    if (!(err instanceof invoices.InvoiceError)) throw err;
    res.locals.flash = { type: 'error', text: err.message };
    await render(req, res, invoiceId, { form: req.body, status: 400 });
  }
}

// POST /admin/invoices/:id/payments
function recordPayment(req, res) {
  const invoiceId = Number(req.params.id);
  return attempt(req, res, invoiceId,
    () => invoices.recordPayment({ invoiceId, amount: req.body.amount, method: req.body.method, paymentDate: req.body.paymentDate, now: nowSql() }),
    (r) => (r.status === 'Paid' ? 'Payment recorded. The invoice is paid in full and ready to ship.' : `Payment recorded. Status is now ${r.status}.`));
}

// POST /admin/invoices/:id/shipments
function createShipment(req, res) {
  const invoiceId = Number(req.params.id);
  return attempt(req, res, invoiceId,
    () => invoices.createShipment({
      invoiceId,
      carrier: req.body.carrier,
      trackingNumber: req.body.trackingNumber,
      locationId: req.body.locationId, // an existing Location_ID, or "new"
      // Only used when locationId is "new"
      newAddress: { name: req.body.newName, address: req.body.newAddress, city: req.body.newCity, state: req.body.newState, zipcode: req.body.newZipcode },
      now: nowSql(),
    }),
    (r) => (r.status === 'Shipped' ? 'Shipment created and marked shipped. The buyer was notified.' : 'Shipment created. Add the tracking number when it ships.'));
}

// POST /admin/invoices/:id/shipments/:shippingId  (status comes from which button was clicked)
function updateShipment(req, res) {
  const invoiceId = Number(req.params.id);
  return attempt(req, res, invoiceId,
    () => invoices.updateShipment({ shippingId: Number(req.params.shippingId), status: req.body.status, trackingNumber: req.body.trackingNumber, now: nowSql() }),
    (r) => `Shipment marked ${r.status.toLowerCase()}. The buyer was notified.`);
}

module.exports = { list, show, recordPayment, createShipment, updateShipment };
