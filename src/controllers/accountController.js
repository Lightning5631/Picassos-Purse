const account = require('../models/accountModel');
const listings = require('../models/listingModel');
const { nowSql } = require('../lib/format');

async function show(req, res) {
  const user = req.session.user;
  const [notifications, myBids, invoices, watchlist, myLots] = await Promise.all([
    account.getNotifications(user.id),
    user.role === 'Buyer' ? account.getMyBids(user.id) : [],
    user.role === 'Buyer' ? account.getMyInvoices(user.id) : [],
    account.getWatchlist(user.id),
    user.role === 'Seller' ? listings.getLotsBySeller(user.id) : [],
  ]);
  // Show which notifications are new this time, then mark them read
  await account.markNotificationsRead(user.id);
  res.render('account', { title: 'My account', notifications, myBids, invoices, watchlist, myLots, now: nowSql() });
}

module.exports = { show };
