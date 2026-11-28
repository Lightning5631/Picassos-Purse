-- 1_PicassosPurse_StoredProcedure_CreateProcedure
-- Pt9: Stored Procedure.
--
-- sp_CloseSession(session_id) settles an auction session after bidding has ended:
--   1. finds every lot in the session that is still Active
--   2. marks it Sold if its top bid meets the reserve price (no reserve = any bid), otherwise Unsold
--   3. creates ONE invoice per winning buyer (INVOICEHEADER, Pending, due 30 days after the
--      session ended) with one INVOICEDETAIL line per artwork they won, at their winning bid
--   4. sends each winner an 'Auction Alert' notification
--   5. returns a one-row summary: lots sold, lots unsold, invoices created
--
-- Shows the procedural (PSM) features from the class notes: input parameters, variables,
-- IF-THEN-ELSE, a cursor with a LOOP, error handlers and a transaction.
-- Everything runs in one transaction: if any step fails, nothing is saved.
--
-- It is called by a user or the DBA, not attached to a table:
--   CALL sp_CloseSession(310);
-- The website's admin "Close and settle" button and its background auto-close job do the same
-- work in JavaScript; this is the database-side version of that process.
--
-- Errors it raises on purpose (SIGNAL SQLSTATE '45000'):
--   'sp_CloseSession: that session does not exist.'
--   'sp_CloseSession: this session has no open lots to settle.'
--
-- Run order for this folder:
--   1 (this file)  creates the procedure
--   2  Test 1, good data: settles a demo session (1 lot sold, 1 unsold, 1 invoice)
--   3  Test 2, error data: tries to settle the same session again and gets an error message
--   4  removes the demo rows

USE `defaultdb`;

DROP PROCEDURE IF EXISTS sp_CloseSession;

DELIMITER $$

CREATE PROCEDURE sp_CloseSession(IN p_session_id INT)
BEGIN
    DECLARE v_session_name VARCHAR(255);
    DECLARE v_end_time     DATETIME;
    DECLARE v_due_date     DATETIME;
    DECLARE v_active_lots  INT DEFAULT 0;
    DECLARE v_sold         INT DEFAULT 0;
    DECLARE v_unsold       INT DEFAULT 0;
    DECLARE v_invoices     INT DEFAULT 0;
    DECLARE v_buyer_id     INT;
    DECLARE v_invoice_id   INT;
    DECLARE v_done         INT DEFAULT 0;

    -- Cursor: each buyer who won at least one lot in this session
    DECLARE winners_cursor CURSOR FOR
        SELECT Buyer_ID FROM tmp_session_winners ORDER BY Buyer_ID;

    -- When a FETCH (or SELECT ... INTO) finds no row, set v_done instead of failing
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

    -- Any SQL error: undo everything, tidy up, and pass the error back to the caller
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        DROP TEMPORARY TABLE IF EXISTS tmp_session_results;
        DROP TEMPORARY TABLE IF EXISTS tmp_session_winners;
        RESIGNAL;
    END;

    -- Look up the session
    SELECT Session_Name, End_Time INTO v_session_name, v_end_time
    FROM AUCTIONSESSION
    WHERE Session_ID = p_session_id;

    IF v_session_name IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'sp_CloseSession: that session does not exist.';
    END IF;

    SET v_done = 0;
    SET v_due_date = v_end_time + INTERVAL 30 DAY;

    START TRANSACTION;

    -- Lock the session's open lots so no bid can land while they are being settled
    SELECT COUNT(*) INTO v_active_lots
    FROM AUCTIONLISTING
    WHERE Session_ID = p_session_id AND Status = 'Active'
    FOR UPDATE;

    IF v_active_lots = 0 THEN
        ROLLBACK;
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'sp_CloseSession: this session has no open lots to settle.';
    END IF;

    -- Work tables (TEMPORARY = private to this connection, removed when it ends).
    -- Each has a primary key, which Aiven requires for every table.
    DROP TEMPORARY TABLE IF EXISTS tmp_session_results;
    DROP TEMPORARY TABLE IF EXISTS tmp_session_winners;
    CREATE TEMPORARY TABLE tmp_session_results (
        Listing_ID  INT PRIMARY KEY,
        Artwork_ID  INT NOT NULL,
        Title       VARCHAR(255) NOT NULL,
        Winner_ID   INT NOT NULL,
        Sale_Price  DECIMAL(10,2) NOT NULL
    );
    CREATE TEMPORARY TABLE tmp_session_winners (
        Buyer_ID INT PRIMARY KEY
    );

    -- Step 1 and 2a: the lots that sold (top bid meets the reserve), with the winner and price
    INSERT INTO tmp_session_results (Listing_ID, Artwork_ID, Title, Winner_ID, Sale_Price)
    SELECT l.Listing_ID, l.Artwork_ID, a.Title,
           (SELECT b.Buyer_ID FROM BID b
             WHERE b.Listing_ID = l.Listing_ID
             ORDER BY b.Bid_Amount DESC, b.Bid_Time
             LIMIT 1),
           (SELECT MAX(b.Bid_Amount) FROM BID b WHERE b.Listing_ID = l.Listing_ID)
    FROM AUCTIONLISTING l
    INNER JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
    WHERE l.Session_ID = p_session_id
      AND l.Status = 'Active'
      AND (SELECT MAX(b.Bid_Amount) FROM BID b WHERE b.Listing_ID = l.Listing_ID)
          >= COALESCE(l.Reserve_Price, 0);

    UPDATE AUCTIONLISTING
    SET Status = 'Sold'
    WHERE Listing_ID IN (SELECT Listing_ID FROM tmp_session_results);
    SET v_sold = ROW_COUNT();

    -- Step 2b: every other open lot in the session did not sell
    UPDATE AUCTIONLISTING
    SET Status = 'Unsold'
    WHERE Session_ID = p_session_id AND Status = 'Active';
    SET v_unsold = ROW_COUNT();

    -- Step 3 and 4: one invoice per winner, using a cursor to loop over the winners
    INSERT INTO tmp_session_winners (Buyer_ID)
    SELECT DISTINCT Winner_ID FROM tmp_session_results;

    OPEN winners_cursor;
    winners_loop: LOOP
        FETCH winners_cursor INTO v_buyer_id;
        IF v_done = 1 THEN
            LEAVE winners_loop;
        END IF;

        -- The invoice header for this buyer
        INSERT INTO INVOICEHEADER (Buyer_ID, Session_ID, Invoice_Date, Due_Date, Payment_Status)
        VALUES (v_buyer_id, p_session_id, v_end_time, v_due_date, 'Pending');
        SET v_invoice_id = LAST_INSERT_ID();
        SET v_invoices = v_invoices + 1;

        -- One line per artwork this buyer won
        INSERT INTO INVOICEDETAIL (Invoice_ID, Artwork_ID, Sale_Price)
        SELECT v_invoice_id, Artwork_ID, Sale_Price
        FROM tmp_session_results
        WHERE Winner_ID = v_buyer_id;

        -- Tell the buyer about each win
        INSERT INTO NOTIFICATION (User_ID, Message, Sent_Time, Is_Read, Notification_Type, Listing_ID)
        SELECT v_buyer_id,
               CONCAT('You won "', Title, '" for $', FORMAT(Sale_Price, 2),
                      '. Invoice #', v_invoice_id, ' is due ', DATE_FORMAT(v_due_date, '%b %e, %Y'), '.'),
               v_end_time, FALSE, 'Auction Alert', Listing_ID
        FROM tmp_session_results
        WHERE Winner_ID = v_buyer_id;
    END LOOP;
    CLOSE winners_cursor;

    COMMIT;

    DROP TEMPORARY TABLE IF EXISTS tmp_session_results;
    DROP TEMPORARY TABLE IF EXISTS tmp_session_winners;

    -- Step 5: summary for whoever called the procedure
    SELECT p_session_id   AS Session_ID,
           v_session_name AS Session_Name,
           v_sold         AS Lots_Sold,
           v_unsold       AS Lots_Unsold,
           v_invoices     AS Invoices_Created;
END $$

DELIMITER ;
