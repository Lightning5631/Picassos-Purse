-- 2_PicassosPurse_StoredProcedure_Test1_GoodData
-- Pt9 Stored Procedure, Test 1: GOOD data. sp_CloseSession settles a finished session.
--
-- Run after script 1. This script builds a small, separate demo auction so the test doesn't
-- touch the real sample sessions:
--   'Pt9 StoredProcedure Demo Session', Nov 1 to Nov 3, 2026 (bidding is over), two lots:
--     Lot A: opening bid $1,000, reserve $1,500. Bids $1,000, $1,100, $1,600 -> beats reserve
--     Lot B: opening bid $500,   reserve $2,000. One bid of $600            -> under reserve
-- The bids follow the auction rules, so they are accepted even if the trigger from the Trigger
-- folder is installed.
-- Safe to run again: it removes the demo rows from any earlier run first.
--
-- Expected result of the CALL (one summary row):
--   Lots_Sold = 1 (lot A at $1,600), Lots_Unsold = 1 (lot B), Invoices_Created = 1
-- The SELECTs after it show lot A Sold and lot B Unsold, one Pending invoice for $1,600.00 due
-- Dec 3, 2026, and one 'Auction Alert' notification for the winner.

USE `defaultdb`;

-- Remove leftovers from an earlier run (child rows before parent rows)
SET @old_session = (SELECT MIN(Session_ID) FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 StoredProcedure Demo Session');
DELETE FROM NOTIFICATION
WHERE Listing_ID IN (SELECT Listing_ID FROM AUCTIONLISTING WHERE Session_ID = @old_session);
DELETE FROM INVOICEDETAIL
WHERE Invoice_ID IN (SELECT Invoice_ID FROM INVOICEHEADER WHERE Session_ID = @old_session);
DELETE FROM INVOICEHEADER WHERE Session_ID = @old_session;
DELETE FROM BID
WHERE Listing_ID IN (SELECT Listing_ID FROM AUCTIONLISTING WHERE Session_ID = @old_session);
DELETE FROM AUCTIONLISTING WHERE Session_ID = @old_session;
DELETE FROM ARTWORK WHERE Title LIKE 'Pt9 StoredProcedure Demo Painting%';
DELETE FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 StoredProcedure Demo Session';

-- Demo session (already ended)
INSERT INTO AUCTIONSESSION (Session_Name, Start_Time, End_Time)
VALUES ('Pt9 StoredProcedure Demo Session', '2026-11-01 10:00:00', '2026-11-03 20:00:00');
SET @session_id = LAST_INSERT_ID();

-- People: one active seller and two different active buyers
SET @seller_id = (SELECT MIN(User_ID) FROM `USER` WHERE User_Role = 'Seller' AND Account_Status = 'Active');
SET @buyer1_id = (SELECT MIN(User_ID) FROM `USER` WHERE User_Role = 'Buyer'  AND Account_Status = 'Active');
SET @buyer2_id = (SELECT MIN(User_ID) FROM `USER`
                  WHERE User_Role = 'Buyer' AND Account_Status = 'Active' AND User_ID <> @buyer1_id);

-- Artworks and lots
INSERT INTO ARTWORK (Artist_ID, Genre, Title, Year_Created, Medium)
VALUES ((SELECT MIN(Artist_ID) FROM ARTIST), 'Abstract', 'Pt9 StoredProcedure Demo Painting A', 2024, 'Oil Painting');
SET @artwork_a = LAST_INSERT_ID();

INSERT INTO ARTWORK (Artist_ID, Genre, Title, Year_Created, Medium)
VALUES ((SELECT MIN(Artist_ID) FROM ARTIST), 'Landscape', 'Pt9 StoredProcedure Demo Painting B', 2025, 'Watercolor');
SET @artwork_b = LAST_INSERT_ID();

INSERT INTO AUCTIONLISTING (Session_ID, Artwork_ID, Seller_ID, Starting_Bid, Reserve_Price, Status)
VALUES (@session_id, @artwork_a, @seller_id, 1000.00, 1500.00, 'Active');
SET @lot_a = LAST_INSERT_ID();

INSERT INTO AUCTIONLISTING (Session_ID, Artwork_ID, Seller_ID, Starting_Bid, Reserve_Price, Status)
VALUES (@session_id, @artwork_b, @seller_id, 500.00, 2000.00, 'Active');
SET @lot_b = LAST_INSERT_ID();

-- Bids placed during the session
INSERT INTO BID (Listing_ID, Buyer_ID, Bid_Amount, Bid_Time) VALUES (@lot_a, @buyer1_id, 1000.00, '2026-11-02 12:00:00');
INSERT INTO BID (Listing_ID, Buyer_ID, Bid_Amount, Bid_Time) VALUES (@lot_a, @buyer2_id, 1100.00, '2026-11-02 13:00:00');
INSERT INTO BID (Listing_ID, Buyer_ID, Bid_Amount, Bid_Time) VALUES (@lot_a, @buyer1_id, 1600.00, '2026-11-02 14:00:00');
INSERT INTO BID (Listing_ID, Buyer_ID, Bid_Amount, Bid_Time) VALUES (@lot_b, @buyer2_id,  600.00, '2026-11-02 15:00:00');

SELECT @session_id AS Demo_Session, @lot_a AS Lot_A, @lot_b AS Lot_B,
       @buyer1_id AS Buyer_1, @buyer2_id AS Buyer_2, @seller_id AS Seller;

-- Before: both lots are still Active
SELECT Listing_ID, Starting_Bid, Reserve_Price, Status
FROM AUCTIONLISTING
WHERE Session_ID = @session_id;

-- THE TEST
CALL sp_CloseSession(@session_id);

-- After: lot statuses
SELECT Listing_ID, Starting_Bid, Reserve_Price, Status
FROM AUCTIONLISTING
WHERE Session_ID = @session_id;

-- After: the invoice the procedure created
SELECT h.Invoice_ID, h.Buyer_ID, h.Invoice_Date, h.Due_Date, h.Payment_Status, a.Title, d.Sale_Price
FROM INVOICEHEADER h
INNER JOIN INVOICEDETAIL d ON d.Invoice_ID = h.Invoice_ID
INNER JOIN ARTWORK a       ON a.Artwork_ID = d.Artwork_ID
WHERE h.Session_ID = @session_id;

-- After: the winner's notification
SELECT User_ID, Notification_Type, Message
FROM NOTIFICATION
WHERE Listing_ID IN (@lot_a, @lot_b);
