-- 4_PicassosPurse_Trigger_CheckAndCleanup
-- Pt9 Trigger: confirm the results of both tests, then remove the demo rows.
--
-- Expected result of the first SELECT: exactly ONE bid on the demo lot, the $1,000.00 bid from
-- Test 1. The $1,050.00 bid from Test 2 is missing because the trigger blocked it.
-- The trigger itself stays in place (it protects every future bid).

USE `defaultdb`;

SET @session_id = (SELECT Session_ID FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 Trigger Demo Session');

-- Check: only the good bid was saved
SELECT b.Bid_ID, b.Listing_ID, b.Buyer_ID, b.Bid_Amount, b.Bid_Time
FROM BID b
INNER JOIN AUCTIONLISTING l ON l.Listing_ID = b.Listing_ID
WHERE l.Session_ID = @session_id
ORDER BY b.Bid_Time;

SELECT COUNT(*) AS Bids_Saved,
       CASE WHEN COUNT(*) = 1 THEN 'PASS: only the good bid was saved' ELSE 'CHECK: unexpected bids' END AS Result
FROM BID b
INNER JOIN AUCTIONLISTING l ON l.Listing_ID = b.Listing_ID
WHERE l.Session_ID = @session_id;

-- Clean up (child rows before parent rows)
DELETE FROM BID
WHERE Listing_ID IN (SELECT Listing_ID FROM AUCTIONLISTING WHERE Session_ID = @session_id);
DELETE FROM AUCTIONLISTING WHERE Session_ID = @session_id;
DELETE FROM ARTWORK WHERE Title = 'Pt9 Trigger Demo Painting';
DELETE FROM AUCTIONSESSION WHERE Session_ID = @session_id;
