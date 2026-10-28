/*
 * models/invoiceModel.js: invoices, payments and shipping
 * (INVOICEHEADER, INVOICEDETAIL, PAYMENT, SHIPPING and new LOCATION rows).
 *
 * Money is compared in whole CENTS (integers) rather than dollars, because computers store
 * decimals like 0.1 slightly inaccurately: 0.1 + 0.2 !== 0.3 in JavaScript, but 10 + 20 === 30.
 */
const db = require('../config/db');
const { money, date } = require('../lib/format');

// A rule was broken (overpayment, shipping an unpaid invoice...); shown to the admin on the page
class InvoiceError extends Error {}

// The only values the forms accept (anything else is rejected)
const PAYMENT_METHODS = ['Credit Card', 'Debit Card', 'Bank Transfer', 'Cash'];
const CARRIERS = ['FedEx', 'UPS', 'USPS', 'DHL'];
// Which shipping status can follow which (a tiny "state machine"):
// Pending -> Shipped -> Delivered, and Shipped/Delivered -> Returned. Returned is final.
const SHIPPING_NEXT = {
  Pending: ['Shipped'],
  Shipped: ['Delivered', 'Returned'],
  Delivered: ['Returned'],
  Returned: [],
};

// Dollars -> whole cents: "12.34" -> 1234
const cents = (v) => Math.round(Number(v) * 100);

// One rule for Payment_Status, used everywhere:
//   fully paid -> Paid;  past the due date -> Overdue;  some money paid -> Partial;  nothing paid -> Pending
function statusFor(totalCents, paidCents, dueDate, now) {
  if (totalCents > 0 && paidCents >= totalCents) return 'Paid';
  if (dueDate && dueDate < now) return 'Overdue';
  return paidCents > 0 ? 'Partial' : 'Pending';
}

// Columns for an invoice row: header fields, the buyer, the session, plus computed
// Total (sum of line items), Paid (sum of payments) and the newest shipment's status
const INVOICE_FIELDS = `
  h.Invoice_ID, h.Buyer_ID, h.Session_ID, h.Invoice_Date, h.Due_Date, h.Payment_Status,
  u.First_Name, u.Last_Name, u.Email, u.Location_ID AS Buyer_Location_ID,
  s.Session_Name,
  (SELECT COALESCE(SUM(d.Sale_Price), 0) FROM INVOICEDETAIL d WHERE d.Invoice_ID = h.Invoice_ID) AS Total,
  (SELECT COALESCE(SUM(p.Amount_Paid), 0) FROM PAYMENT p WHERE p.Invoice_ID = h.Invoice_ID) AS Paid,
  (SELECT sh.Shipping_Status FROM SHIPPING sh WHERE sh.Invoice_ID = h.Invoice_ID
    ORDER BY sh.Shipping_ID DESC LIMIT 1) AS Shipping_Status`;

// Connect each invoice to its buyer and its auction session
const INVOICE_JOINS = `
  FROM INVOICEHEADER h
  JOIN \`USER\` u ON u.User_ID = h.Buyer_ID
  JOIN AUCTIONSESSION s ON s.Session_ID = h.Session_ID`;

// The invoice list page. filter: 'unpaid' | 'to-ship' | 'all'
async function listInvoices(filter = 'unpaid') {
  // Pick the WHERE clause for the chosen filter (unknown filter -> no WHERE = all)
  const where = {
    unpaid: `WHERE h.Payment_Status <> 'Paid'`,
    // paid, and no shipment has been delivered yet
    'to-ship': `WHERE h.Payment_Status = 'Paid' AND NOT EXISTS (
                  SELECT 1 FROM SHIPPING sh WHERE sh.Invoice_ID = h.Invoice_ID AND sh.Shipping_Status = 'Delivered')`,
    all: '',
  }[filter] ?? '';
  const [rows] = await db.query(`SELECT ${INVOICE_FIELDS} ${INVOICE_JOINS} ${where} ORDER BY h.Due_Date, h.Invoice_ID`);
  return rows;
}

// Everything for one invoice's page: header, line items, payments, shipments
async function getInvoice(invoiceId) {
  const [[invoice]] = await db.query(`SELECT ${INVOICE_FIELDS} ${INVOICE_JOINS} WHERE h.Invoice_ID = ?`, [invoiceId]);
  if (!invoice) return null;
  // Run the three detail queries at the same time (Promise.all waits for all three)
  const [[lines], [payments], [shipments]] = await Promise.all([
    // The artworks on the invoice
    db.query(
      `SELECT d.InvoiceDetail_ID, d.Sale_Price, a.Artwork_ID, a.Title, ar.Name AS Artist_Name
         FROM INVOICEDETAIL d
         JOIN ARTWORK a ON a.Artwork_ID = d.Artwork_ID
         JOIN ARTIST ar ON ar.Artist_ID = a.Artist_ID
        WHERE d.Invoice_ID = ? ORDER BY d.InvoiceDetail_ID`,
      [invoiceId]
    ),
    // The payments received, oldest first
    db.query('SELECT Payment_ID, Payment_Date, Amount_Paid, Payment_Method FROM PAYMENT WHERE Invoice_ID = ? ORDER BY Payment_Date, Payment_ID', [invoiceId]),
    // The shipments with their delivery address
    db.query(
      `SELECT sh.Shipping_ID, sh.Carrier, sh.Tracking_Number, sh.Shipping_Status,
              loc.Location_ID, loc.Location_Name, loc.Address_Line, loc.City, loc.State, loc.Zipcode
         FROM SHIPPING sh JOIN LOCATION loc ON loc.Location_ID = sh.Location_ID
        WHERE sh.Invoice_ID = ? ORDER BY sh.Shipping_ID`,
      [invoiceId]
    ),
  ]);
  const balance = (cents(invoice.Total) - cents(invoice.Paid)) / 100;            // what's still owed
  const openShipment = shipments.find((s) => s.Shipping_Status !== 'Returned');   // a live shipment, if any
  // canShip: paid in full and nothing already on its way (a Returned shipment can be re-sent)
  return { ...invoice, Balance: balance, lines, payments, shipments, canShip: invoice.Payment_Status === 'Paid' && !openShipment };
}

// All saved addresses (the "Deliver to" dropdown)
async function getLocations() {
  const [rows] = await db.query('SELECT Location_ID, Location_Name, Address_Line, City, State, Zipcode FROM LOCATION ORDER BY Location_Name');
  return rows;
}

// Sends a notification to a buyer, using the transaction's connection so it's saved (or undone) with everything else
async function notify(conn, userId, type, message, now) {
  await conn.query(
    `INSERT INTO NOTIFICATION (User_ID, Message, Sent_Time, Is_Read, Notification_Type) VALUES (?, ?, ?, 0, ?)`,
    [userId, message, now, type]
  );
}

// Runs fn(conn, invoice) inside a transaction with the invoice row locked.
// This is the same begin/commit/rollback/release pattern as bidModel, wrapped up so
// recordPayment, markOverdue and createShipment don't each repeat it.
async function withLockedInvoice(invoiceId, fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // Lock the invoice so two payments recorded at once can't both pass the "no overpayment" check
    const [[invoice]] = await conn.query('SELECT * FROM INVOICEHEADER WHERE Invoice_ID = ? FOR UPDATE', [invoiceId]);
    if (!invoice) throw new InvoiceError('That invoice does not exist.');
    const result = await fn(conn, invoice); // do the actual work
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

// Records a payment against an invoice and updates its Payment_Status
async function recordPayment({ invoiceId, amount, method, paymentDate, now }) {
  // Basic checks before opening a transaction
  const amountCents = cents(amount);
  if (!Number.isFinite(amountCents) || amountCents <= 0) throw new InvoiceError('Enter a payment amount above $0.');
  if (!PAYMENT_METHODS.includes(method)) throw new InvoiceError('Choose a payment method from the list.');
  // Accept a "YYYY-MM-DD" date from the form; default to today
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(paymentDate || '')) ? paymentDate : now.slice(0, 10);
  if (paidOn > now.slice(0, 10)) throw new InvoiceError('The payment date can’t be in the future.');

  return withLockedInvoice(invoiceId, async (conn, invoice) => {
    // Can't pay before the invoice existed
    if (paidOn < String(invoice.Invoice_Date).slice(0, 10)) throw new InvoiceError(`The payment date can’t be before the invoice date (${date(invoice.Invoice_Date)}).`);
    // Fresh totals, read inside the lock
    const [[sums]] = await conn.query(
      `SELECT (SELECT COALESCE(SUM(Sale_Price), 0) FROM INVOICEDETAIL WHERE Invoice_ID = ?) AS Total,
              (SELECT COALESCE(SUM(Amount_Paid), 0) FROM PAYMENT WHERE Invoice_ID = ?) AS Paid`,
      [invoiceId, invoiceId]
    );
    const total = cents(sums.Total);
    const paid = cents(sums.Paid);
    const balance = total - paid;
    // No paying a paid invoice, and no paying more than is owed
    if (balance <= 0) throw new InvoiceError('This invoice is already paid in full.');
    if (amountCents > balance) throw new InvoiceError(`That’s more than the balance due. The most you can record is ${money(balance / 100)}.`);

    // Save the payment
    await conn.query(
      'INSERT INTO PAYMENT (Invoice_ID, Payment_Date, Amount_Paid, Payment_Method) VALUES (?, ?, ?, ?)',
      [invoiceId, paidOn, amountCents / 100, method]
    );
    // Work out and save the new status
    const newPaid = paid + amountCents;
    const status = statusFor(total, newPaid, invoice.Due_Date, now);
    await conn.query('UPDATE INVOICEHEADER SET Payment_Status = ? WHERE Invoice_ID = ?', [status, invoiceId]);

    // Let the buyer know (a receipt, or a "paid in full" message)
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
// Called by the auto-close job every minute.
async function markOverdue(now) {
  // Candidates: still Pending/Partial and past due, with their balance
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
    if (cents(r.Balance) <= 0) continue; // nothing owed: skip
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

// Saves a new delivery address typed on the shipping form; returns its Location_ID.
// Uses the caller's transaction connection so it's undone if the shipment fails.
async function createLocation(conn, { name, address, city, state, zipcode }) {
  // Trim everything; state is upper-cased so "ny" becomes "NY"
  const fields = { name: String(name || '').trim(), address: String(address || '').trim(), city: String(city || '').trim(),
    state: String(state || '').trim().toUpperCase(), zipcode: String(zipcode || '').trim() };
  if (!fields.address || !fields.city || !fields.zipcode) throw new InvoiceError('Enter the street address, city and ZIP code.');
  if (!/^[A-Z]{2}$/.test(fields.state)) throw new InvoiceError('Enter the state as a two-letter code, like NY.'); // LOCATION.State is CHAR(2)
  // Same rule as the chk_location_zipcode CHECK constraint, checked here first so the admin gets a clear message
  if (!/^[0-9]{5}(-[0-9]{4})?$/.test(fields.zipcode)) throw new InvoiceError('Enter the ZIP code as 5 digits, like 10001 (or ZIP+4, like 10001-1234).');
  const [r] = await conn.query(
    'INSERT INTO LOCATION (Location_Name, Address_Line, City, State, Zipcode) VALUES (?, ?, ?, ?, ?)',
    [fields.name || 'Delivery address', fields.address, fields.city, fields.state, fields.zipcode]
  );
  return r.insertId;
}

// Creates a shipment for a paid invoice. With a tracking number it starts as Shipped, otherwise Pending.
async function createShipment({ invoiceId, carrier, trackingNumber, locationId, newAddress, now }) {
  if (!CARRIERS.includes(carrier)) throw new InvoiceError('Choose a carrier from the list.');
  const tracking = String(trackingNumber || '').trim() || null; // blank -> NULL

  return withLockedInvoice(invoiceId, async (conn, invoice) => {
    // Rule: ship only paid invoices
    if (invoice.Payment_Status !== 'Paid') throw new InvoiceError('Only invoices that are paid in full can be shipped.');
    // Rule: one live shipment per invoice (a Returned one can be replaced)
    const [[open]] = await conn.query(
      `SELECT Shipping_ID FROM SHIPPING WHERE Invoice_ID = ? AND Shipping_Status <> 'Returned' LIMIT 1`, [invoiceId]);
    if (open) throw new InvoiceError('This invoice already has a shipment. Update that one instead.');
    // Rule: tracking numbers are UNIQUE in the SHIPPING table; give a friendly message instead of a database error
    if (tracking) {
      const [[dup]] = await conn.query('SELECT Shipping_ID FROM SHIPPING WHERE Tracking_Number = ?', [tracking]);
      if (dup) throw new InvoiceError('That tracking number is already used by another shipment.');
    }

    // Where it's going: a new address typed on the form, or an existing LOCATION
    let destination;
    if (locationId === 'new') {
      destination = await createLocation(conn, newAddress);
    } else {
      const [[loc]] = await conn.query('SELECT Location_ID FROM LOCATION WHERE Location_ID = ?', [locationId]);
      if (!loc) throw new InvoiceError('Choose a delivery address, or enter a new one.');
      destination = loc.Location_ID;
    }

    // Save the shipment
    const status = tracking ? 'Shipped' : 'Pending';
    const [r] = await conn.query(
      'INSERT INTO SHIPPING (Invoice_ID, Location_ID, Carrier, Tracking_Number, Shipping_Status) VALUES (?, ?, ?, ?, ?)',
      [invoiceId, destination, carrier, tracking, status]
    );
    // Tell the buyer if it's already on its way
    if (status === 'Shipped') {
      await notify(conn, invoice.Buyer_ID, 'Shipping Update', `Invoice #${invoiceId} has shipped with ${carrier}. Tracking number: ${tracking}.`, now);
    }
    return { shippingId: r.insertId, status };
  });
}

// Moves a shipment to its next status (e.g. Pending -> Shipped), optionally adding the tracking number
async function updateShipment({ shippingId, status, trackingNumber, now }) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // Load and lock the shipment, plus the buyer to notify
    const [[ship]] = await conn.query(
      `SELECT sh.*, h.Buyer_ID FROM SHIPPING sh JOIN INVOICEHEADER h ON h.Invoice_ID = sh.Invoice_ID
        WHERE sh.Shipping_ID = ? FOR UPDATE OF sh`,
      [shippingId]
    );
    if (!ship) throw new InvoiceError('That shipment does not exist.');
    // Rule: only the allowed next steps (see SHIPPING_NEXT at the top)
    if (!(SHIPPING_NEXT[ship.Shipping_Status] || []).includes(status)) {
      throw new InvoiceError(`A shipment that is ${ship.Shipping_Status.toLowerCase()} can’t be changed to ${String(status).toLowerCase()}.`);
    }
    // Use the newly typed tracking number, or keep the existing one
    const tracking = String(trackingNumber || '').trim() || ship.Tracking_Number;
    if (status === 'Shipped' && !tracking) throw new InvoiceError('Add the tracking number before marking it shipped.');
    if (tracking && tracking !== ship.Tracking_Number) {
      const [[dup]] = await conn.query('SELECT Shipping_ID FROM SHIPPING WHERE Tracking_Number = ? AND Shipping_ID <> ?', [tracking, shippingId]);
      if (dup) throw new InvoiceError('That tracking number is already used by another shipment.');
    }

    // Save the change and tell the buyer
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
