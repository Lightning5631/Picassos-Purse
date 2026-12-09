# Picasso's Purse: Art Gallery & Auction Engine

CISY 5403 Database Concepts team project by Luis and Donovan.

Picasso's Purse is an online art auction house. Buyers browse timed auction sessions, place bids on artwork, and keep a watchlist. Gallery staff list new artwork, close sessions, and handle invoices, payments, and shipping. The data lives in a MySQL 8 database hosted on Aiven, and the website is a Node.js / Express app that reads and writes that database live.

**Live site:** https://picassos-purse.onrender.com
*(It's on a free host, so the first visit can take up to a minute to wake the server.)*

## Demo logins

| Role  | Email                       | Password        |
|-------|-----------------------------|-----------------|
| Buyer | `buyer@picassospurse.demo`  | `PicassoDemo1!` |
| Admin | `admin@picassospurse.demo`  | `PicassoDemo1!` |
| Seller| `seller@picassospurse.demo` | `PicassoDemo1!` |

You can also make your own Buyer or Seller account with **Create account**.

## Pt10: try it out (two related tables)

### 1. AUCTIONLISTING → BID (one lot has many bids)

1. Log in as the **Buyer**.
2. On the **Auctions** (home) page, open any lot in the session that is open now.
3. Enter an amount in **Your bid (at least $…)** and press **Place bid**.
4. The new row in the **BID** table appears right away in the lot's **Bid history** and as the new high bid. It also shows up under **Your bids** on your account page (your name in the top menu).
5. Try a bid that's too low, or bid again while you're already the high bidder. The site refuses it and explains why. The database's `trg_Bid_BeforeInsert` trigger enforces the same rules.

### 2. ARTWORK → AUCTIONLISTING (admin catalog)

1. Log in as the **Admin**, click **Admin**, then **Sessions and lots**.
2. Add a **New artwork** (a row in ARTWORK).
3. Use **List a lot** to put that artwork into a session (a row in AUCTIONLISTING). It now appears in the session list and on the public home page.

### 3. Also on the site

- **Admin → Invoices and shipping:** open an invoice (INVOICEHEADER + INVOICEDETAIL), record a payment (PAYMENT), and create a shipment (SHIPPING with a LOCATION).
- **Auto-close:** when a session's end time passes, the server marks each lot Sold or Unsold against its reserve price. It then creates one invoice per winner and notifies them.
- **Exhibitions:** the gallery's current and past exhibitions.

## How it's built (MVC)

```
server.js              entry point: sessions, middleware, starts the auto-close job
src/config/db.js       MySQL connection pool to Aiven (SSL with ca.pem)
src/routes/index.js    URL → controller map
src/controllers/       one file per area: auction, auth, account, exhibition, admin, ...
src/models/            all SQL lives here (parameterized queries, transactions for bids/closing)
src/views/             EJS page templates
public/css/style.css   styling
src/jobs/autoClose.js  closes ended sessions every 60 seconds
```

Every file is commented line by line.

## Database deliverables (folder `database/`)

| Part | Folder / file |
|------|---------------|
| DDL (create tables)        | `PicassosPurse_CreateTables/`, `PicassosPurse_DDL.zip` |
| Inserts (mock data)        | `PicassosPurse_Inserts/`, `PicassosPurse_Inserts.zip` |
| Pt7a security & CHECK constraints | `PicassosPurse_SecurityDeliverables/`, `PicassosPurse_SecurityAndUserConstraints.zip` |
| Pt8 DML queries            | `PicassosPurse_DMLQueries/` |
| Pt9 UDF + view + tests     | `PicassosPurse_UDF/`, `PicassosPurse_UDF.zip` |
| Pt9 Trigger + tests        | `PicassosPurse_Trigger/`, `PicassosPurse_Trigger.zip` |
| Pt9 Stored procedure + tests | `PicassosPurse_StoredProcedure/`, `PicassosPurse_StoredProcedure.zip` |

The ERD, Gantt chart, and planning documents are in `docs/`.

## Run it on your own computer

You need Node.js 20 or newer and a MySQL 8 database.

1. `npm install`
2. Create a file named `.env` in this folder containing:
   ```
   DATABASE_URL=mysql://USER:PASSWORD@HOST:PORT/defaultdb
   ```
   The password isn't in this repository on purpose; ask us for the connection string. `ca.pem` is Aiven's public certificate, so the connection is encrypted.
3. *(Only for a brand-new, empty database)* `npm run load-db` creates the tables, loads the data, and adds the constraints, views, function, trigger, procedure, and demo accounts.
4. `npm start`, then open http://localhost:3000

Other commands:
- `npm run sql -- path/to/file.sql` runs any SQL script and prints the results.
- Visiting `/test-db` checks the database connection.
