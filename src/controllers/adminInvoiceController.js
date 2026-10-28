// Admin: invoices, recording payments, and shipping
const invoices = require('../models/invoiceModel');
const { nowSql } = require('../lib/format');

const FILTERS = { unpaid: 'Unpaid', 'to-ship': 'Paid, not yet delivered', all: 'All invoices' };

async function list(req, res) {
  const filter = FILTERS[req.query.show] ? req.query.show : 'unpaid';
  const rows = await invoices.listInvoices(filter);
  res.render('admin-invoices', { title: 'Invoices and shipping', rows, filter, FILTERS, now: nowSql() });
}

async function render(req, res, invoiceId, { form = {}, status = 200 } = {}) {
  const [invoice, locations] = await Promise.all([invoices.getInvoice(invoiceId), invoices.getLocations()]);
  if (!invoice) return res.status(404).render('error', { title: 'Invoice not found', message: 'There is no invoice with that number.' });
  res.status(status).render('admin-invoice', {
    title: `Invoice #${invoice.Invoice_ID}`,
    invoice,
    locations,
    form,
    today: nowSql().slice(0, 10),
    methods: invoices.PAYMENT_METHODS,
    carriers: invoices.CARRIERS,
    nextStatuses: invoices.SHIPPING_NEXT,
  });
}

const show = (req, res) => render(req, res, Number(req.params.id));

// Run an action; validation errors re-show the invoice page with the typed values kept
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

function recordPayment(req, res) {
  const invoiceId = Number(req.params.id);
  return attempt(req, res, invoiceId,
    () => invoices.recordPayment({ invoiceId, amount: req.body.amount, method: req.body.method, paymentDate: req.body.paymentDate, now: nowSql() }),
    (r) => (r.status === 'Paid' ? 'Payment recorded. The invoice is paid in full and ready to ship.' : `Payment recorded. Status is now ${r.status}.`));
}

function createShipment(req, res) {
  const invoiceId = Number(req.params.id);
  return attempt(req, res, invoiceId,
    () => invoices.createShipment({
      invoiceId,
      carrier: req.body.carrier,
      trackingNumber: req.body.trackingNumber,
      locationId: req.body.locationId,
      newAddress: { name: req.body.newName, address: req.body.newAddress, city: req.body.newCity, state: req.body.newState, zipcode: req.body.newZipcode },
      now: nowSql(),
    }),
    (r) => (r.status === 'Shipped' ? 'Shipment created and marked shipped. The buyer was notified.' : 'Shipment created. Add the tracking number when it ships.'));
}

function updateShipment(req, res) {
  const invoiceId = Number(req.params.id);
  return attempt(req, res, invoiceId,
    () => invoices.updateShipment({ shippingId: Number(req.params.shippingId), status: req.body.status, trackingNumber: req.body.trackingNumber, now: nowSql() }),
    (r) => `Shipment marked ${r.status.toLowerCase()}. The buyer was notified.`);
}

module.exports = { list, show, recordPayment, createShipment, updateShipment };
