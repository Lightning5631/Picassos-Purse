-- 4. PicassosPurse_SecurityConstraints
-- Pt7a: data-integrity (security) constraints.
--
-- CHECK constraints make MySQL itself reject bad data, no matter where it comes from
-- (the website, MySQL Workbench, a typo in an INSERT script). MySQL 8.0.16+ enforces them.
-- Each one is named chk_<table>_<rule> so an error message says exactly which rule was broken, e.g.
--   ERROR 3819: Check constraint 'chk_bid_amount_positive' is violated.
--
-- Run AFTER the tables are created and filled (ALTER TABLE checks the existing rows too).
-- `npm run load-db` runs this file automatically right after the INSERT scripts.
--
-- Rules that compare against OTHER tables (a bid must beat the current high bid, a payment
-- can't exceed the balance) can't be CHECK constraints; the application enforces those
-- inside transactions, and they are good candidates for the Pt9 trigger.

USE `defaultdb`;

-- LOCATION: two capital letters for the state, US ZIP (12345 or 12345-6789)
ALTER TABLE LOCATION
  ADD CONSTRAINT chk_location_state   CHECK (REGEXP_LIKE(State, '^[A-Z]{2}$', 'c')),
  ADD CONSTRAINT chk_location_zipcode CHECK (REGEXP_LIKE(Zipcode, '^[0-9]{5}(-[0-9]{4})?$'));

-- ARTIST: a believable birth year when one is given
ALTER TABLE ARTIST
  ADD CONSTRAINT chk_artist_birth_year CHECK (Birth_Year IS NULL OR Birth_Year BETWEEN 1000 AND 2100);

-- AUCTIONSESSION: a session must end after it starts
ALTER TABLE AUCTIONSESSION
  ADD CONSTRAINT chk_session_times CHECK (End_Time > Start_Time);

-- USER: only known roles and statuses (this is what stops anyone from becoming an
-- unknown role like 'SuperAdmin'), a plausible email, and phone as 555-555-5555
ALTER TABLE `USER`
  ADD CONSTRAINT chk_user_role   CHECK (User_Role IN ('Buyer', 'Seller', 'Admin')),
  ADD CONSTRAINT chk_user_status CHECK (Account_Status IN ('Active', 'Pending', 'Suspended')),
  ADD CONSTRAINT chk_user_email  CHECK (Email LIKE '%_@_%._%'),
  ADD CONSTRAINT chk_user_phone  CHECK (Phone IS NULL OR REGEXP_LIKE(Phone, '^[0-9]{3}-[0-9]{3}-[0-9]{4}$'));

-- ARTWORK: a believable year when one is given
ALTER TABLE ARTWORK
  ADD CONSTRAINT chk_artwork_year CHECK (Year_Created IS NULL OR Year_Created BETWEEN 1000 AND 2100);

-- EXHIBITION: can't close before it opens (an open-ended exhibition has no End_Date)
ALTER TABLE EXHIBITION
  ADD CONSTRAINT chk_exhibition_dates CHECK (End_Date IS NULL OR End_Date >= Start_Date);

-- AUCTIONLISTING: positive opening bid, reserve not below it, and only the four lot statuses
ALTER TABLE AUCTIONLISTING
  ADD CONSTRAINT chk_listing_starting_bid CHECK (Starting_Bid > 0),
  ADD CONSTRAINT chk_listing_reserve      CHECK (Reserve_Price IS NULL OR Reserve_Price >= Starting_Bid),
  ADD CONSTRAINT chk_listing_status       CHECK (Status IN ('Active', 'Sold', 'Unsold', 'Cancelled'));

-- INVOICEHEADER: due date not before the invoice date, and only the four payment statuses
ALTER TABLE INVOICEHEADER
  ADD CONSTRAINT chk_invoice_due_date CHECK (Due_Date IS NULL OR Due_Date >= Invoice_Date),
  ADD CONSTRAINT chk_invoice_status   CHECK (Payment_Status IN ('Pending', 'Partial', 'Paid', 'Overdue'));

-- BID: no zero or negative bids
ALTER TABLE BID
  ADD CONSTRAINT chk_bid_amount_positive CHECK (Bid_Amount > 0);

-- INVOICEDETAIL: no zero or negative sale prices
ALTER TABLE INVOICEDETAIL
  ADD CONSTRAINT chk_invoicedetail_price CHECK (Sale_Price > 0);

-- PAYMENT: positive amounts and only accepted payment methods
ALTER TABLE PAYMENT
  ADD CONSTRAINT chk_payment_amount CHECK (Amount_Paid > 0),
  ADD CONSTRAINT chk_payment_method CHECK (Payment_Method IN ('Credit Card', 'Debit Card', 'Bank Transfer', 'Cash'));

-- SHIPPING: known carriers and statuses; a package can't be Shipped or Delivered without a tracking number
ALTER TABLE SHIPPING
  ADD CONSTRAINT chk_shipping_carrier  CHECK (Carrier IN ('FedEx', 'UPS', 'USPS', 'DHL')),
  ADD CONSTRAINT chk_shipping_status   CHECK (Shipping_Status IN ('Pending', 'Shipped', 'Delivered', 'Returned')),
  ADD CONSTRAINT chk_shipping_tracking CHECK (Shipping_Status IN ('Pending', 'Returned') OR Tracking_Number IS NOT NULL);

-- NOTIFICATION: only the notification types the system sends
ALTER TABLE NOTIFICATION
  ADD CONSTRAINT chk_notification_type CHECK (Notification_Type IN
    ('Auction Alert', 'Exhibition Alert', 'Bid Update', 'Payment Reminder', 'Payment Received', 'Shipping Update'));

-- To list every constraint after running this:
--   SELECT TABLE_NAME, CONSTRAINT_NAME, CHECK_CLAUSE
--     FROM information_schema.CHECK_CONSTRAINTS cc
--     JOIN information_schema.TABLE_CONSTRAINTS tc USING (CONSTRAINT_SCHEMA, CONSTRAINT_NAME)
--    WHERE CONSTRAINT_SCHEMA = 'defaultdb'
--    ORDER BY TABLE_NAME;
