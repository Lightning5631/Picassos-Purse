-- 3_PicassosPurse_Trigger_Test2_BadData
-- Pt9 Trigger, Test 2: BAD data. The trigger steps in and stops the INSERT.
--
-- Run after script 2. The demo lot now has a $1,000.00 high bid, so the lowest bid allowed is
-- $1,000 + the $100 increment = $1,100.00. A different buyer tries to bid only $1,050.00.
--
-- Expected result: the INSERT fails with
--   Error Code: 1644. Bid rejected: the lowest bid allowed is $1,100.00.
-- and the bid is NOT saved. Script 4 proves that before it cleans up.
-- (The error stops this script there; that's the trigger doing its job.)

USE `defaultdb`;

-- Find the demo lot from script 2 by name, so this script also works in a new connection
SET @lot_id = (SELECT l.Listing_ID
               FROM AUCTIONLISTING l
               INNER JOIN AUCTIONSESSION s ON s.Session_ID = l.Session_ID
               WHERE s.Session_Name = 'Pt9 Trigger Demo Session');

-- A second active buyer (not the one who placed the $1,000 bid, so rule 5 doesn't apply)
SET @buyer2_id = (SELECT MIN(User_ID) FROM `USER`
                  WHERE User_Role = 'Buyer' AND Account_Status = 'Active'
                    AND User_ID NOT IN (SELECT Buyer_ID FROM BID WHERE Listing_ID = @lot_id));

-- What's on the lot right now
SELECT @lot_id AS Demo_Lot, @buyer2_id AS Bidder,
       (SELECT MAX(Bid_Amount) FROM BID WHERE Listing_ID = @lot_id) AS Current_High_Bid,
       1050.00 AS Attempted_Bid;

-- THE TEST: too low. The trigger rejects it with SIGNAL SQLSTATE '45000'.
INSERT INTO BID (Listing_ID, Buyer_ID, Bid_Amount, Bid_Time)
VALUES (@lot_id, @buyer2_id, 1050.00, '2027-01-11 12:30:00');
