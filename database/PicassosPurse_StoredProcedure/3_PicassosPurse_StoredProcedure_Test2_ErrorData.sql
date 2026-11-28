-- 3_PicassosPurse_StoredProcedure_Test2_ErrorData
-- Pt9 Stored Procedure, Test 2: data that produces an ERROR MESSAGE.
--
-- Run after script 2. The demo session was settled there, so none of its lots are Active.
-- Settling it a second time would create duplicate invoices, so the procedure refuses.
--
-- Expected result: the CALL fails with
--   Error Code: 1644. sp_CloseSession: this session has no open lots to settle.
-- Nothing is changed (the procedure rolls back), and the error stops this script there.
-- (If script 2 was never run, the session isn't found and the message is instead
--  'sp_CloseSession: that session does not exist.' - the procedure's other error.)

USE `defaultdb`;

-- Find the demo session from script 2 by name, so this script also works in a new connection
SET @session_id = (SELECT MIN(Session_ID) FROM AUCTIONSESSION WHERE Session_Name = 'Pt9 StoredProcedure Demo Session');

-- What the procedure will see: no Active lots left
SELECT @session_id AS Demo_Session,
       SUM(Status = 'Active') AS Active_Lots,
       SUM(Status = 'Sold')   AS Sold_Lots,
       SUM(Status = 'Unsold') AS Unsold_Lots
FROM AUCTIONLISTING
WHERE Session_ID = @session_id;

-- THE TEST: close the same session again
CALL sp_CloseSession(@session_id);
