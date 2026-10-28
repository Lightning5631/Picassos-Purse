// Invoices, payments and shipping.
const db = require('../config/db');
const { money, date } = require('../lib/format');

class InvoiceError extends Error {}

const PAYMENT_METHODS = ['Credit Card', 'Debit Card', 'Bank Transfer', 'Cash'];
const CARRIERS = ['FedEx', 'UPS', 'USPS', 'DHL'];
// Which shipping status can follow which
const SHIPPING_NEXT = {
  Pending: ['Shipped'],
  Shipped: ['Delivered', 'Returned'],
  Delivered: ['Returned'],
  Returned: [],
};

const cents = (v) => Math.round(Number(v) * 100);

// One rule for Payment_Status, used everywhere
function statusFor(totalCents, paidCents, dueDate, now) {
  if (totalCents > 0 && paidCents >= totalCents) return 'Paid';
  if (dueDate && dueDate < now) return 'Overdue';
  return paidCents > 0 ? 'Partial' : 'Pending';
}

const INVOICE_FIELDS = `
  h.Invoice_ID, h.Buyer_ID, h.Session_ID, h.Invoice_Date, h.Due_Date, h.Payment_Status,
  u.First_Name, u.Last_Name, u.Email, u.Location_ID AS Buyer_Location_ID,
  s.Session_Name,
  (SELECT COALESCE(SUM(d.Sale_Price), 0) FROM INVOICEDETAIL d WHERE d.Invoice_ID = h.Invoice_ID) AS Total,
  (SELECT COALESCE(SUM(p.Amount_Paid), 0) FROM PAYMENT p WHERE p.Invoice_ID = h.Invoice_ID) AS Paid,
  (SELECT sh.Shipping_Status FROM SHIPPING sh WHERE sh.Invoice_ID = h.Invoice_ID
    ORDER BY sh.Shipping_ID DESC LIMIT 1) AS Shipping_Status`;

const INVOICE_JOINS = `
  FROM INVOICEHEADER h
  JOIN \`USER\` u ON u.User_ID = h.Buyer_ID
  JOIN AUCTIONSESSION s ON s.Session_ID = h.Session_ID`;

// filter: 'unpaid' | 'to-ship' | 'all'
async function listInvoices(filter = 'unpaid') {
  const where = {
    unpaid: `WHERE h.Payment_Status <> 'Paid'`,
    'to-ship': `WHERE h.Payment_Status = 'Paid' AND NOT EXISTS (
                  SELECT 1 FROM SHIPPING sh WHERE sh.Invoice_ID = h.Invoice_ID AND sh.Shipping_Status = 'Delivered')`,
    all: '',
  }[filter] ?? '';
  const [rows] = await db.query(`SELECT ${INVOICE_FIELDS} ${INVOICE_JOINS} ${where} ORDER BY h.Due_Date, h.Invoice_ID`);
  return rows;
}

async function getInvoice(invoiceId) {
  const [[invoice]] = await db.query(`SELECT ${INVOICE_FIELDS} ${INVOICE_JOINS} WHERE h.Invoice_ID = ?`, [invoiceId]);
  if (!invoice) return null;
  const [[lines], [payments], [shipments]] = await Promise.all([
    db.query(
      `SELECT d.InvoiceDetail_ID, d.Sale_Price, a.Artwork_ID, a.Title, ar.Name AS Artist_Name
         FROM INVOICEDETAIL d
         JOIN ARTWORK a ON a.Artwork_ID = d.Artwork_ID
         JOIN ARTIST ar ON ar.Artist_ID = a.Artist_ID
        WHERE d.Invoice_ID = ? ORDER BY d.InvoiceDetail_ID`,
      [invoiceId]
    ),
    db.query('SELECT Payment_ID, Payment_Date, Amount_Paid, Payment_Method FROM PAYMENT WHERE Invoice_ID = ? ORDER BY Payment_Date, Payment_ID', [invoiceId]),
    db.query(
      `SELECT sh.Shipping_ID, sh.Carrier, sh.Tracking_Number, sh.Shipping_Status,
              loc.Location_ID, loc.Location_Name, loc.Address_Line, loc.City, loc.State, loc.Zipcode
         FROM SHIPPING sh JOIN LOCATION loc ON loc.Location_ID = sh.Location_ID
        WHERE sh.Invoice_ID = ? ORDER BY sh.Shipping_ID`,
      [invoiceId]
    ),
  ]);
  const balance = (cents(invoice.Total) - cents(invoice.Paid)) / 100;
  const openShipment = shipments.find((s) => s.Shipping_Status !== 'Returned');
  return { ...invoice, Balance: balance, lines, payments, shipments, canShip: invoice.Payment_Status === 'Paid' && !openShipment };
}

async function getLocations() {
  const [rows] = await db.query('SELECT Location_ID, Location_Name, Address_Line, City, State, Zipcode FROM LOCATION ORDER BY Location_Name');
  return rows;
}

async function notify(conn, userId, type, message, now) {
  await conn.query(
    `INSERT INTO NOTIFICATION (User_ID, Message, Sent_Time, Is_Read, Notification_Type) VALUES (?, ?, ?, 0, ?)`,
    [userId, message, now, type]
  );
}

// Runs fn(conn, invoice) inside a transaction with the invoice row locked
async function withLockedInvoice(invoiceId, fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[invoice]] = await conn.query('SELECT * FROM INVOICEHEADER WHERE Invoice_ID = ? FOR UPDATE', [invoiceId]);
    if (!invoice) throw new InvoiceError('That invoice does not exist.');
    const result = await fn(conn, invoice);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// ---------- payments ----------

async function recordPayment({ invoiceId, amount, method, paymentDate, now }) {
  const amountCents = cents(amount);
  if (!Number.isFinite(amountCents) || amountCents <= 0) throw new InvoiceError('Enter a payment amount above $0.');
  if (!PAYMENT_METHODS.includes(method)) throw new InvoiceError('Choose a payment method from the list.');
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(paymentDate || '')) ? paymentDate : now.slice(0, 10);
  if (paidOn > now.slice(0, 10)) throw new InvoiceError('The payment date can’t be in the future.');

  return withLockedInvoice(invoiceId, async (conn, invoice) => {
    if (paidOn < String(invoice.Invoice_Date).slice(0, 10)) throw new InvoiceError(`The payment date can’t be before the invoice date (${date(invoice.Invoice_Date)}).`);
    const [[sums]] = await conn.query(
      `SELECT (SELECT COALESCE(SUM(Sale_Price), 0) FROM INVOICEDETAIL WHERE Invoice_ID = ?) AS Total,
              (SELECT COALESCE(SUM(Amount_Paid), 0) FROM PAYMENT WHERE Invoice_ID = ?) AS Paid`,
      [invoiceId, invoiceId]
    );
    const total = cents(sums.Total);
    const paid = cents(sums.Paid);
    const balance = total - paid;
    if (balance <= 0) throw new InvoiceError('This invoice is already paid in full.');
    if (amountCents > balance) throw new InvoiceError(`That’s more than the balance due. The most you can record is ${money(balance / 100)}.`);

    await conn.query(
      'INSERT INTO PAYMENT (Invoice_ID, Payment_Date, Amount_Paid, Payment_Method) VALUES (?, ?, ?, ?)',
      [invoiceId, paidOn, amountCents / 100, method]
    );
    const newPaid = paid + amountCents;
    const status = statusFor(total, newPaid, invoice.Due_Date, now);
    await conn.query('UPDATE INVOICEHEADER SET Payment_Status = ? WHERE Invoice_ID = ?', [status, invoiceId]);

    const remaining = (total - newPaid) / 100;
    await notify(conn, invoice.Buyer_ID, 'Payment Received',
      remaining > 0
        ? `We received ${money(amountCents / 100)} for invoice #${invoiceId}. ${money(remaining)} is still due by ${date(invoice.Due_Date)}.`
        : `Invoice #${invoiceId} is paid in full. Thank you. We’ll let you know when it ships.`,
      now);
    return { status, remaining };
  });
}

// Unpaid invoices past their due date become Overdue (once), with a reminder. Returns the invoice IDs changed.
async function markOverdue(now) {
  const [rows] = await db.query(
    `SELECT h.Invoice_ID, h.Buyer_ID, h.Due_Date,
            (SELECT COALESCE(SUM(d.Sale_Price), 0) FROM INVOICEDETAIL d WHERE d.Invoice_ID = h.Invoice_ID) -
            (SELECT COALESCE(SUM(p.Amount_Paid), 0) FROM PAYMENT p WHERE p.Invoice_ID = h.Invoice_ID) AS Balance
       FROM INVOICEHEADER h
      WHERE h.Payment_Status IN ('Pending', 'Partial') AND h.Due_Date < ?`,
    [now]
  );
  const changed = [];
  for (const r of rows) {
    if (cents(r.Balance) <= 0) continue;
    await withLockedInvoice(r.Invoice_ID, async (conn, inv) => {
      if (!['Pending', 'Partial'].includes(inv.Payment_Status)) return; // changed since we looked
      await conn.query(`UPDATE INVOICEHEADER SET Payment_Status = 'Overdue' WHERE Invoice_ID = ?`, [r.Invoice_ID]);
      await notify(conn, r.Buyer_ID, 'Payment Reminder',
        `Invoice #${r.Invoice_ID} was due ${date(r.Due_Date)} and has ${money(r.Balance)} unpaid.`, now);
      changed.push(r.Invoice_ID);
    });
  }
  return changed;
}

// ---------- shipping ----------

async function createLocation(conn, { name, address, city, state, zipcode }) {
  const fields = { name: String(name || '').trim(), address: String(address || '').trim(), city: String(city || '').trim(),
    state: String(state || '').trim().toUpperCase(), zipcode: String(zipcode || '').trim() };
  if (!fields.address || !fields.city || !fields.zipcode) throw new InvoiceError('Enter the street address, city and ZIP code.');
  if (!/^[A-Z]{2}$/.test(fields.state)) throw new InvoiceError('Enter the state as a two-letter code, like NY.');
  const [r] = await conn.query(
    'INSERT INTO LOCATION (Location_Name, Address_Line, City, State, Zipcode) VALUES (?, ?, ?, ?, ?)',
    [fields.name || 'Delivery address', fields.address, fields.city, fields.state, fields.zipcode]
  );
  return r.insertId;
}

async function createShipment({ invoiceId, carrier, trackingNumber, locationId, newAddress, now }) {
  if (!CARRIERS.includes(carrier)) throw new InvoiceError('Choose a carrier from the list.');
  const tracking = String(trackingNumber || '').trim() || null;

  return withLockedInvoice(invoiceId, async (conn, invoice) => {
    if (invoice.Payment_Status !== 'Paid') throw new InvoiceError('Only invoices that are paid in full can be shipped.');
    const [[open]] = await conn.query(
      `SELECT Shipping_ID FROM SHIPPING WHERE Invoice_ID = ? AND Shipping_Status <> 'Returned' LIMIT 1`, [invoiceId]);
    if (open) throw new InvoiceError('This invoice already has a shipment. Update that one instead.');
    if (tracking) {
      const [[dup]] = await conn.query('SELECT Shipping_ID FROM SHIPPING WHERE Tracking_Number = ?', [tracking]);
      if (dup) throw new InvoiceError('That tracking number is already used by another shipment.');
    }

    let destination;
    if (locationId === 'new') {
      destination = await createLocation(conn, newAddress);
    } else {
      const [[loc]] = await conn.query('SELECT Location_ID FROM LOCATION WHERE Location_ID = ?', [locationId]);
      if (!loc) throw new InvoiceError('Choose a delivery address, or enter a new one.');
      destination = loc.Location_ID;
    }

    const status = tracking ? 'Shipped' : 'Pending';
    const [r] = await conn.query(
      'INSERT INTO SHIPPING (Invoice_ID, Location_ID, Carrier, Tracking_Number, Shipping_Status) VALUES (?, ?, ?, ?, ?)',
      [invoiceId, destination, carrier, tracking, status]
    );
    if (status === 'Shipped') {
      await notify(conn, invoice.Buyer_ID, 'Shipping Update', `Invoice #${invoiceId} has shipped with ${carrier}. Tracking number: ${tracking}.`, now);
    }
    return { shippingId: r.insertId, status };
  });
}

async function updateShipment({ shippingId, status, trackingNumber, now }) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[ship]] = await conn.query(
      `SELECT sh.*, h.Buyer_ID FROM SHIPPING sh JOIN INVOICEHEADER h ON h.Invoice_ID = sh.Invoice_ID
        WHERE sh.Shipping_ID = ? FOR UPDATE OF sh`,
      [shippingId]
    );
    if (!ship) throw new InvoiceError('That shipment does not exist.');
    if (!(SHIPPING_NEXT[ship.Shipping_Status] || []).includes(status)) {
      throw new InvoiceError(`A shipment that is ${ship.Shipping_Status.toLowerCase()} can’t be changed to ${String(status).toLowerCase()}.`);
    }
    const tracking = String(trackingNumber || '').trim() || ship.Tracking_Number;
    if (status === 'Shipped' && !tracking) throw new InvoiceError('Add the tracking number before marking it shipped.');
    if (tracking && tracking !== ship.Tracking_Number) {
      const [[dup]] = await conn.query('SELECT Shipping_ID FROM SHIPPING WHERE Tracking_Number = ? AND Shipping_ID <> ?', [tracking, shippingId]);
      if (dup) throw new InvoiceError('That tracking number is already used by another shipment.');
    }

    await conn.query('UPDATE SHIPPING SET Shipping_Status = ?, Tracking_Number = ? WHERE Shipping_ID = ?', [status, tracking, shippingId]);
    const messages = {
      Shipped: `Invoice #${ship.Invoice_ID} has shipped with ${ship.Carrier}. Tracking number: ${tracking}.`,
      Delivered: `Invoice #${ship.Invoice_ID} was delivered. Enjoy your new artwork.`,
      Returned: `The shipment for invoice #${ship.Invoice_ID} was returned to the gallery. We’ll contact you to arrange delivery.`,
    };
    await notify(conn, ship.Buyer_ID, 'Shipping Update', messages[status], now);
    await conn.commit();
    return { invoiceId: ship.Invoice_ID, status };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  PAYMENT_METHODS, CARRIERS, SHIPPING_NEXT, InvoiceError, statusFor,
  listInvoices, getInvoice, getLocations, recordPayment, markOverdue, createShipment, updateShipment,
};
