-- 2. PicassosPurse_Trigger_ValidateBid
-- Pt9: Trigger (a BEFORE INSERT trigger on BID).
--
-- trg_Bid_BeforeInsert runs automatically just before MySQL saves every new BID row,
-- and rejects the bid (SIGNAL SQLSTATE '45000') if it breaks an auction rule:
--   1. the lot must exist and still be Active
--   2. the bid's time must fall inside its auction session's start and end time
--   3. the bidder must be a Buyer account that is Active
--   4. a seller can't bid on their own lot
--   5. the bidder can't outbid themselves (they already have the high bid)
--   6. the amount must be at least fn_MinimumNextBid(lot)   (needs script 1 first)
--
-- Why a trigger: CHECK constraints can only look at the row being saved, but these rules
-- compare the new bid against OTHER tables (the lot, its session, the user, earlier bids).
-- The website already checks the same rules before inserting; the trigger makes the database
-- enforce them too, so a bid typed straight into MySQL can't break them either.
--
-- Create it AFTER the INSERT scripts have loaded: older bids in the sample data belong to lots
-- that have since closed, and the trigger would (correctly) refuse to insert them today.

USE `defaultdb`;

DROP TRIGGER IF EXISTS trg_Bid_BeforeInsert;

DELIMITER $$

CREATE TRIGGER trg_Bid_BeforeInsert
BEFORE INSERT ON BID
FOR EACH ROW
BEGIN
    DECLARE v_status     VARCHAR(50);
    DECLARE v_seller_id  INT;
    DECLARE v_start      DATETIME;
    DECLARE v_end        DATETIME;
    DECLARE v_role       VARCHAR(50);
    DECLARE v_account    VARCHAR(50);
    DECLARE v_leader_id  INT;
    DECLARE v_minimum    DECIMAL(10,2);
    DECLARE v_message    VARCHAR(255);

    -- The lot and its session
    SELECT l.Status, l.Seller_ID, s.Start_Time, s.End_Time
      INTO v_status, v_seller_id, v_start, v_end
    FROM AUCTIONLISTING l
    INNER JOIN AUCTIONSESSION s ON s.Session_ID = l.Session_ID
    WHERE l.Listing_ID = NEW.Listing_ID;

    -- Rule 1: lot exists and is open
    IF v_status IS NULL OR v_status <> 'Active' THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Bid rejected: this lot is not open for bidding.';
    END IF;

    -- Rule 2: inside the session's bidding window
    IF NEW.Bid_Time < v_start OR NEW.Bid_Time >= v_end THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Bid rejected: the bid time is outside this auction session.';
    END IF;

    -- Rule 3: an active Buyer account
    SELECT User_Role, Account_Status INTO v_role, v_account
    FROM `USER`
    WHERE User_ID = NEW.Buyer_ID;

    IF v_role IS NULL OR v_role <> 'Buyer' OR v_account <> 'Active' THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Bid rejected: only active Buyer accounts can bid.';
    END IF;

    -- Rule 4: not the seller's own lot
    IF NEW.Buyer_ID = v_seller_id THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Bid rejected: a seller cannot bid on their own lot.';
    END IF;

    -- Rule 5: not already the high bidder (earliest bid wins a tie)
    SELECT Buyer_ID INTO v_leader_id
    FROM BID
    WHERE Listing_ID = NEW.Listing_ID
    ORDER BY Bid_Amount DESC, Bid_Time
    LIMIT 1;

    IF v_leader_id = NEW.Buyer_ID THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Bid rejected: this buyer already has the highest bid.';
    END IF;

    -- Rule 6: at least the minimum next bid (the user-defined function from script 1)
    SET v_minimum = fn_MinimumNextBid(NEW.Listing_ID);
    IF NEW.Bid_Amount < v_minimum THEN
        SET v_message = CONCAT('Bid rejected: the lowest bid allowed is $', FORMAT(v_minimum, 2), '.');
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = v_message;
    END IF;
END $$

DELIMITER ;
