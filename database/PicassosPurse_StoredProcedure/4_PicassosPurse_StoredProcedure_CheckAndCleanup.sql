-- 4_PicassosPurse_StoredProcedure_CheckAndCleanup
-- Pt9 Stored Procedure: confirm the error in Test 2 changed nothing, then remove the demo rows.
--
-- Expected result of the first SELECT: still exactly ONE invoice for the demo session
-- (the failed second CALL in Test 2 did not create another one).
-- The procedure itself stays in place.

USE `defaultdb`;

SET @session_id = (SELECT MIN(Session_ID) FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 StoredProcedure Demo Session');

-- Check: one invoice, not two
SELECT COUNT(*) AS Invoices_For_Demo_Session,
       CASE WHEN COUNT(*) = 1 THEN 'PASS: the second close was refused and changed nothing'
            ELSE 'CHECK: unexpected invoice count' END AS Result
FROM INVOICEHEADER
WHERE Session_ID = @session_id;

-- Clean up (child rows before parent rows)
DELETE FROM NOTIFICATION
WHERE Listing_ID IN (SELECT Listing_ID FROM AUCTIONLISTING WHERE Session_ID = @session_id);
DELETE FROM INVOICEDETAIL
WHERE Invoice_ID IN (SELECT Invoice_ID FROM INVOICEHEADER WHERE Session_ID = @session_id);
DELETE FROM INVOICEHEADER WHERE Session_ID = @session_id;
DELETE FROM BID
WHERE Listing_ID IN (SELECT Listing_ID FROM AUCTIONLISTING WHERE Session_ID = @session_id);
DELETE FROM AUCTIONLISTING WHERE Session_ID = @session_id;
DELETE FROM ARTWORK WHERE Title LIKE 'Pt9 StoredProcedure Demo Painting%';
DELETE FROM AUCTIONSESSION WHERE Session_ID = @session_id;
