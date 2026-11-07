-- 4. PicassosPurse_PSM_TestData
-- Pt9: data to run the User-Defined Function, the Trigger and the Stored Procedure.
-- Run scripts 1, 2 and 3 first. This script can be run as many times as you like:
-- it removes its own demo rows at the start and again at the end.
--
-- What it does:
--   Part 1  creates a demo auction session (Nov 1 to Nov 3, 2026, already over) with two lots
--   Part 2  User-Defined Function: fn_MinimumNextBid on its own and inside a SELECT
--   Part 3  Trigger: valid bids are ACCEPTED; bids that break a rule are REJECTED with the reason
--   Part 4  Stored Procedure: CALL sp_CloseSession settles the demo session (one lot sells,
--           one doesn't, one invoice and one notification are created), then a bid on the
--           closed lot is rejected by the trigger
--   Part 5  cleans up
--
-- Uses the demo accounts that `npm run load-db` creates (buyer@ / seller@picassospurse.demo).
--
-- Testing helper: sp_Pt9_TryBid tries to insert one bid and reports ACCEPTED or REJECTED with
-- the trigger's message, instead of stopping the script at the first rejected bid.
-- It exists only for this test script and is dropped at the end.

USE `defaultdb`;


-- ---------- Part 0: remove leftovers from an earlier run (children before parents) ----------

DELETE FROM NOTIFICATION
WHERE Listing_ID IN (SELECT Listing_ID FROM AUCTIONLISTING
                     WHERE Session_ID IN (SELECT Session_ID FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 Demo Session'));
DELETE FROM INVOICEDETAIL
WHERE Invoice_ID IN (SELECT Invoice_ID FROM INVOICEHEADER
                     WHERE Session_ID IN (SELECT Session_ID FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 Demo Session'));
DELETE FROM INVOICEHEADER
WHERE Session_ID IN (SELECT Session_ID FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 Demo Session');
DELETE FROM BID
WHERE Listing_ID IN (SELECT Listing_ID FROM AUCTIONLISTING
                     WHERE Session_ID IN (SELECT Session_ID FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 Demo Session'));
DELETE FROM AUCTIONLISTING
WHERE Session_ID IN (SELECT Session_ID FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 Demo Session');
DELETE FROM ARTWORK WHERE Title LIKE 'Pt9 Demo Painting%';
DELETE FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 Demo Session';

DROP PROCEDURE IF EXISTS sp_Pt9_TryBid;

DELIMITER $$

CREATE PROCEDURE sp_Pt9_TryBid(IN p_test VARCHAR(100), IN p_listing_id INT, IN p_buyer_id INT,
                               IN p_amount DECIMAL(10,2), IN p_bid_time DATETIME)
BEGIN
    -- If the INSERT fails (the trigger signals an error), report the reason instead of stopping
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        GET DIAGNOSTICS CONDITION 1 @pt9_reason = MESSAGE_TEXT;
        SELECT p_test AS Test, p_amount AS Amount, 'REJECTED' AS Result, @pt9_reason AS Reason;
    END;

    INSERT INTO BID (Listing_ID, Buyer_ID, Bid_Amount, Bid_Time)
    VALUES (p_listing_id, p_buyer_id, p_amount, p_bid_time);

    SELECT p_test AS Test, p_amount AS Amount, 'ACCEPTED' AS Result,
           CONCAT('Saved as Bid_ID ', LAST_INSERT_ID()) AS Reason;
END $$

DELIMITER ;


-- ---------- Part 1: demo data ----------

INSERT INTO AUCTIONSESSION (Session_Name, Start_Time, End_Time)
VALUES ('Pt9 Demo Session', '2026-11-01 10:00:00', '2026-11-03 20:00:00');
SET @session_id = LAST_INSERT_ID();

SET @seller_id    = (SELECT User_ID FROM `USER` WHERE Email = 'seller@picassospurse.demo');
SET @buyer1_id    = (SELECT User_ID FROM `USER` WHERE Email = 'buyer@picassospurse.demo');
SET @buyer2_id    = (SELECT MIN(User_ID) FROM `USER`
                     WHERE User_Role = 'Buyer' AND Account_Status = 'Active' AND User_ID <> @buyer1_id);
SET @suspended_id = (SELECT MIN(User_ID) FROM `USER`
                     WHERE User_Role = 'Buyer' AND Account_Status = 'Suspended');

INSERT INTO ARTWORK (Artist_ID, Genre, Title, Year_Created, Medium)
VALUES ((SELECT MIN(Artist_ID) FROM ARTIST), 'Abstract', 'Pt9 Demo Painting A', 2024, 'Oil Painting');
SET @artwork_a = LAST_INSERT_ID();

INSERT INTO ARTWORK (Artist_ID, Genre, Title, Year_Created, Medium)
VALUES ((SELECT MIN(Artist_ID) FROM ARTIST), 'Landscape', 'Pt9 Demo Painting B', 2025, 'Watercolor');
SET @artwork_b = LAST_INSERT_ID();

-- Lot A: opening bid $1,000, reserve $1,500.   Lot B: opening bid $500, reserve $2,000.
INSERT INTO AUCTIONLISTING (Session_ID, Artwork_ID, Seller_ID, Starting_Bid, Reserve_Price, Status)
VALUES (@session_id, @artwork_a, @seller_id, 1000.00, 1500.00, 'Active');
SET @lot_a = LAST_INSERT_ID();

INSERT INTO AUCTIONLISTING (Session_ID, Artwork_ID, Seller_ID, Starting_Bid, Reserve_Price, Status)
VALUES (@session_id, @artwork_b, @seller_id, 500.00, 2000.00, 'Active');
SET @lot_b = LAST_INSERT_ID();

SELECT @session_id AS Demo_Session, @lot_a AS Lot_A, @lot_b AS Lot_B,
       @buyer1_id AS Buyer_1, @buyer2_id AS Buyer_2, @seller_id AS Seller, @suspended_id AS Suspended_Buyer;


-- ---------- Part 2: User-Defined Function ----------

-- Called on its own: no bids yet, so the minimum is the opening bid ($1,000.00)
SELECT fn_MinimumNextBid(@lot_a) AS Lot_A_Minimum_Before_Any_Bids;

-- Called inside a SELECT, once per row
SELECT Listing_ID, Starting_Bid, Reserve_Price, fn_MinimumNextBid(Listing_ID) AS Minimum_Next_Bid
FROM AUCTIONLISTING
WHERE Session_ID = @session_id;

-- A lot that doesn't exist returns NULL
SELECT fn_MinimumNextBid(-1) AS Unknown_Lot;


-- ---------- Part 3: Trigger (every INSERT INTO BID goes through trg_Bid_BeforeInsert) ----------

CALL sp_Pt9_TryBid('1. Opening bid on lot A',             @lot_a, @buyer1_id,    1000.00, '2026-11-02 12:00:00');

-- After one $1,000 bid, the minimum is $1,000 + $100 increment = $1,100.00
SELECT fn_MinimumNextBid(@lot_a) AS Lot_A_Minimum_After_First_Bid;

CALL sp_Pt9_TryBid('2. Too low (minimum is $1,100)',      @lot_a, @buyer2_id,    1050.00, '2026-11-02 12:30:00');
CALL sp_Pt9_TryBid('3. Buyer outbidding themselves',      @lot_a, @buyer1_id,    1200.00, '2026-11-02 12:45:00');
CALL sp_Pt9_TryBid('4. Seller account trying to bid',     @lot_a, @seller_id,    1200.00, '2026-11-02 12:50:00');
CALL sp_Pt9_TryBid('5. Suspended buyer',                  @lot_a, @suspended_id, 1200.00, '2026-11-02 12:55:00');
CALL sp_Pt9_TryBid('6. Bid after the session ended',      @lot_a, @buyer2_id,    1200.00, '2026-11-04 09:00:00');
CALL sp_Pt9_TryBid('7. Valid outbid',                     @lot_a, @buyer2_id,    1100.00, '2026-11-02 13:00:00');
CALL sp_Pt9_TryBid('8. Valid outbid, now above reserve',  @lot_a, @buyer1_id,    1600.00, '2026-11-02 14:00:00');
CALL sp_Pt9_TryBid('9. Bid on lot B (below its reserve)', @lot_b, @buyer2_id,     600.00, '2026-11-02 15:00:00');

-- Only the accepted bids were saved
SELECT b.Bid_ID, b.Listing_ID, CONCAT(u.First_Name, ' ', u.Last_Name) AS Bidder, b.Bid_Amount, b.Bid_Time
FROM BID b
INNER JOIN `USER` u ON u.User_ID = b.Buyer_ID
WHERE b.Listing_ID IN (@lot_a, @lot_b)
ORDER BY b.Bid_Time;


-- ---------- Part 4: Stored Procedure ----------

-- Expected: Lots_Sold = 1 (lot A, $1,600 beats the $1,500 reserve), Lots_Unsold = 1 (lot B),
-- Invoices_Created = 1 (buyer 1)
CALL sp_CloseSession(@session_id);

SELECT Listing_ID, Status
FROM AUCTIONLISTING
WHERE Session_ID = @session_id;

SELECT h.Invoice_ID, h.Buyer_ID, h.Invoice_Date, h.Due_Date, h.Payment_Status, a.Title, d.Sale_Price
FROM INVOICEHEADER h
INNER JOIN INVOICEDETAIL d ON d.Invoice_ID = h.Invoice_ID
INNER JOIN ARTWORK a       ON a.Artwork_ID = d.Artwork_ID
WHERE h.Session_ID = @session_id;

SELECT User_ID, Notification_Type, Message
FROM NOTIFICATION
WHERE Listing_ID IN (@lot_a, @lot_b);

-- The trigger now refuses bids on the closed lot
CALL sp_Pt9_TryBid('10. Bid on a lot that has closed',    @lot_a, @buyer2_id,    2000.00, '2026-11-03 10:00:00');


-- ---------- Part 5: clean up (same as Part 0) ----------

DELETE FROM NOTIFICATION
WHERE Listing_ID IN (SELECT Listing_ID FROM AUCTIONLISTING WHERE Session_ID = @session_id);
DELETE FROM INVOICEDETAIL
WHERE Invoice_ID IN (SELECT Invoice_ID FROM INVOICEHEADER WHERE Session_ID = @session_id);
DELETE FROM INVOICEHEADER WHERE Session_ID = @session_id;
DELETE FROM BID WHERE Listing_ID IN (@lot_a, @lot_b);
DELETE FROM AUCTIONLISTING WHERE Session_ID = @session_id;
DELETE FROM ARTWORK WHERE Artwork_ID IN (@artwork_a, @artwork_b);
DELETE FROM AUCTIONSESSION WHERE Session_ID = @session_id;

DROP PROCEDURE IF EXISTS sp_Pt9_TryBid;
