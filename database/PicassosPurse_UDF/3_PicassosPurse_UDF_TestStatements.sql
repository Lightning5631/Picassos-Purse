-- 3_PicassosPurse_UDF_TestStatements
-- Pt9: SQL statements that test the User-Defined Function (script 1) and its view (script 2).
-- These only read data, so they can be run any number of times.
--
-- What each test should show:
--   Test 1  the view: every open lot with its minimum next bid
--   Test 2  a lot with NO bids: the minimum equals its opening bid (rounded up to whole dollars)
--   Test 3  a lot WITH bids: the minimum equals the high bid plus the increment for that price
--   Test 4  a Listing_ID that doesn't exist: the function returns NULL
--   Test 5  the function used directly in a SELECT with a WHERE clause (no view)

USE `defaultdb`;

-- Test 1: read the view, sorted by closing time (views are sorted when they are selected from)
SELECT *
FROM vw_OpenLotMinimumBids
ORDER BY Closes, Lot;

-- Test 2: open lots with no bids yet. Expected: Minimum_Next_Bid = CEILING(Opening_Bid)
SELECT Lot, Artwork, Opening_Bid, Bids, Minimum_Next_Bid,
       CEILING(Opening_Bid) AS Expected
FROM vw_OpenLotMinimumBids
WHERE Bids = 0
ORDER BY Lot;

-- Test 3: open lots that have bids. Expected: Minimum_Next_Bid = High_Bid + increment
--         ($25 under $1,000, $100 under $5,000, $250 under $20,000, $500 above)
SELECT Lot, Artwork, Bids, High_Bid, Minimum_Next_Bid,
       High_Bid + CASE WHEN High_Bid < 1000  THEN 25
                       WHEN High_Bid < 5000  THEN 100
                       WHEN High_Bid < 20000 THEN 250
                       ELSE 500 END AS Expected
FROM vw_OpenLotMinimumBids
WHERE Bids > 0
ORDER BY Lot;

-- Test 4: a lot that doesn't exist. Expected: NULL
SELECT fn_MinimumNextBid(-1) AS Minimum_For_Missing_Lot;

-- Test 5: the function called directly in a SELECT, for the open lots of $3,000 or more
SELECT Listing_ID, Starting_Bid, fn_MinimumNextBid(Listing_ID) AS Minimum_Next_Bid
FROM AUCTIONLISTING
WHERE Status = 'Active'
  AND Starting_Bid >= 3000
ORDER BY Minimum_Next_Bid DESC;
