-- 1_PicassosPurse_UDF_CreateFunction
-- Pt9: User-Defined Function (a scalar-valued stored function).
--
-- fn_MinimumNextBid(listing_id) returns the lowest bid the auction will accept next on a lot:
--   * no bids yet      -> the opening bid, rounded up to whole dollars
--   * already has bids -> the current high bid plus the bid increment for that price:
--                         $25 under $1,000, $100 under $5,000, $250 under $20,000, $500 above
--   * unknown lot      -> NULL
-- These are the same rules the website uses (src/lib/format.js, minNextBid), so the
-- database and the site always agree on the minimum.
--
-- Takes input (a Listing_ID), processes it, returns one value, and can be used inside a SELECT:
--   SELECT Listing_ID, fn_MinimumNextBid(Listing_ID) FROM AUCTIONLISTING WHERE Status = 'Active';
-- Script 2 builds a view on top of it; script 3 tests it.
--
-- Run order for this folder: 1 (this file), 2 (view), 3 (tests).
--
-- READS SQL DATA tells MySQL the function only reads tables (never changes them); MySQL
-- requires a declaration like this when the server keeps a binary log, as Aiven does.

USE `defaultdb`;

DROP FUNCTION IF EXISTS fn_MinimumNextBid;

DELIMITER $$

CREATE FUNCTION fn_MinimumNextBid(p_listing_id INT)
RETURNS DECIMAL(10,2)
READS SQL DATA
BEGIN
    DECLARE v_starting_bid DECIMAL(10,2);
    DECLARE v_high_bid     DECIMAL(10,2);
    DECLARE v_increment    DECIMAL(10,2);

    -- The lot's opening bid (stays NULL if the lot doesn't exist)
    SELECT Starting_Bid INTO v_starting_bid
    FROM AUCTIONLISTING
    WHERE Listing_ID = p_listing_id;

    IF v_starting_bid IS NULL THEN
        RETURN NULL;
    END IF;

    -- The highest bid so far (NULL when nobody has bid)
    SELECT MAX(Bid_Amount) INTO v_high_bid
    FROM BID
    WHERE Listing_ID = p_listing_id;

    -- No bids: the first bid only has to meet the opening bid
    IF v_high_bid IS NULL THEN
        RETURN CEILING(v_starting_bid);
    END IF;

    -- Bids so far: beat the high bid by the increment for its price band
    IF v_high_bid < 1000 THEN
        SET v_increment = 25;
    ELSEIF v_high_bid < 5000 THEN
        SET v_increment = 100;
    ELSEIF v_high_bid < 20000 THEN
        SET v_increment = 250;
    ELSE
        SET v_increment = 500;
    END IF;

    RETURN v_high_bid + v_increment;
END $$

DELIMITER ;
