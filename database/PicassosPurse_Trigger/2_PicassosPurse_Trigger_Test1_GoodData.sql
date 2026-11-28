-- 2_PicassosPurse_Trigger_Test1_GoodData
-- Pt9 Trigger, Test 1: GOOD data. The trigger checks the bid, finds nothing wrong, and lets
-- MySQL save it.
--
-- Run after script 1. This script first builds a small, separate demo auction so the test
-- doesn't touch the real sample lots:
--   'Pt9 Trigger Demo Session', Jan 10 to Jan 12, 2027, with one lot:
--   'Pt9 Trigger Demo Painting', opening bid $1,000.
-- The session is set in the future so the website's auto-close job won't settle it between
-- tests. Every bid below is given a Bid_Time inside that window.
-- Safe to run again: it removes the demo rows from any earlier run first.
--
-- Expected result: the INSERT succeeds, and the last SELECT shows the saved $1,000.00 bid.

USE `defaultdb`;

-- Remove leftovers from an earlier run (child rows before parent rows)
DELETE FROM BID
WHERE Listing_ID IN (SELECT Listing_ID FROM AUCTIONLISTING
                     WHERE Session_ID IN (SELECT Session_ID FROM AUCTIONSESSION
                                          WHERE Session_Name = 'Pt9 Trigger Demo Session'));
DELETE FROM AUCTIONLISTING
WHERE Session_ID IN (SELECT Session_ID FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 Trigger Demo Session');
DELETE FROM ARTWORK WHERE Title = 'Pt9 Trigger Demo Painting';
DELETE FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 Trigger Demo Session';

-- Demo session, artwork and lot
INSERT INTO AUCTIONSESSION (Session_Name, Start_Time, End_Time)
VALUES ('Pt9 Trigger Demo Session', '2027-01-10 10:00:00', '2027-01-12 20:00:00');
SET @session_id = LAST_INSERT_ID();

INSERT INTO ARTWORK (Artist_ID, Genre, Title, Year_Created, Medium)
VALUES ((SELECT MIN(Artist_ID) FROM ARTIST), 'Abstract', 'Pt9 Trigger Demo Painting', 2024, 'Oil Painting');
SET @artwork_id = LAST_INSERT_ID();

-- Seller: the lowest-numbered active Seller account
SET @seller_id = (SELECT MIN(User_ID) FROM `USER` WHERE User_Role = 'Seller' AND Account_Status = 'Active');

INSERT INTO AUCTIONLISTING (Session_ID, Artwork_ID, Seller_ID, Starting_Bid, Reserve_Price, Status)
VALUES (@session_id, @artwork_id, @seller_id, 1000.00, 1500.00, 'Active');
SET @lot_id = LAST_INSERT_ID();

-- Bidder: the lowest-numbered active Buyer account
SET @buyer_id = (SELECT MIN(User_ID) FROM `USER` WHERE User_Role = 'Buyer' AND Account_Status = 'Active');

SELECT @session_id AS Demo_Session, @lot_id AS Demo_Lot, @seller_id AS Seller, @buyer_id AS Buyer;

-- THE TEST: a valid opening bid of $1,000.00 (exactly the opening bid), by an active buyer who
-- is not the seller, during the session. The trigger runs and allows it.
INSERT INTO BID (Listing_ID, Buyer_ID, Bid_Amount, Bid_Time)
VALUES (@lot_id, @buyer_id, 1000.00, '2027-01-11 12:00:00');

-- Proof it was saved
SELECT b.Bid_ID, b.Listing_ID, CONCAT(u.First_Name, ' ', u.Last_Name) AS Bidder,
       b.Bid_Amount, b.Bid_Time, 'ACCEPTED by trg_Bid_BeforeInsert' AS Result
FROM BID b
INNER JOIN `USER` u ON u.User_ID = b.Buyer_ID
WHERE b.Listing_ID = @lot_id;
