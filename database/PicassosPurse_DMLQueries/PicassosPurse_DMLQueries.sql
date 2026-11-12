-- PicassosPurse_DMLQueries
-- Pt8: 20 SQL DML queries for the Art Gallery and Auction Engine (CISY 5403).
--
-- Follows the structure of the class examples ("Example ALTER, UPDATE, SELECT Statements"):
--   Q1 to Q11   SELECT statements, from single-table SELECTs to multi-table INNER JOINs,
--               LEFT JOINs, aggregates (COUNT, SUM, AVG, MIN, MAX), GROUP BY / HAVING and subqueries
--   Q12 to Q19  ALTER TABLE (MODIFY, ADD and DROP a column, ADD INDEX, ADD and DROP a CHECK constraint)
--               together with UPDATE on the whole table and UPDATE on specific records
--   Q20         DELETE specific records
--
-- Reminder from the class notes: UPDATE and DELETE change the DATA in a table;
-- ALTER (and DROP inside ALTER) changes the STRUCTURE of a table.
--
-- This is a stand-alone deliverable: the website does not use it. Run statements one at a time
-- in any MySQL client connected to the database. Q13 to Q16 and Q18 to Q19 undo their own changes.
-- Q12 (wider column), Q17 (new index) and Q20 (old notifications removed) are safe to keep.

USE `defaultdb`;


-- ============================================================================================
-- SELECT STATEMENTS: retrieving data in meaningful ways to make good decisions
-- ============================================================================================

-- Q1. Single-table SELECT with WHERE and ORDER BY:
--     artists born in 1970 or later, A to Z.
SELECT Name, Birth_Year
FROM ARTIST
WHERE Birth_Year >= 1970
ORDER BY Name;

-- Q2. Single-table SELECT with two conditions:
--     lots still up for auction with an opening bid of $3,000 or more, most expensive first.
SELECT Listing_ID, Artwork_ID, Starting_Bid, Reserve_Price
FROM AUCTIONLISTING
WHERE Status = 'Active'
  AND Starting_Bid >= 3000.00
ORDER BY Starting_Bid DESC;

-- Q3. Multiple-table SELECT (INNER JOIN across 4 tables, the same pattern as the class
--     Customer > OrderHeader > OrderDetail > Product example):
--     every buyer who won an artwork for $3,000 or more, sorted by last name.
SELECT u.Last_Name, u.First_Name, a.Title, d.Sale_Price, h.Invoice_Date
FROM `USER` u
INNER JOIN INVOICEHEADER h ON u.User_ID = h.Buyer_ID
INNER JOIN INVOICEDETAIL d ON h.Invoice_ID = d.Invoice_ID
INNER JOIN ARTWORK a       ON a.Artwork_ID = d.Artwork_ID
WHERE d.Sale_Price >= 3000.00
ORDER BY u.Last_Name, u.First_Name;

-- Q4. INNER JOIN (4 tables): every lot open for bidding right now,
--     with its artwork, artist and session, closing soonest first.
SELECT l.Listing_ID AS Lot, a.Title, ar.Name AS Artist, s.Session_Name, s.End_Time AS Closes, l.Starting_Bid
FROM AUCTIONLISTING l
INNER JOIN ARTWORK a        ON a.Artwork_ID = l.Artwork_ID
INNER JOIN ARTIST ar        ON ar.Artist_ID = a.Artist_ID
INNER JOIN AUCTIONSESSION s ON s.Session_ID = l.Session_ID
WHERE l.Status = 'Active'
  AND NOW() BETWEEN s.Start_Time AND s.End_Time
ORDER BY s.End_Time, l.Listing_ID;

-- Q5. LEFT JOIN with COUNT and MAX: bidding activity per lot. The LEFT JOIN keeps lots
--     with no bids at all (they show 0 bids and no high bid).
SELECT l.Listing_ID AS Lot, a.Title, l.Status, l.Starting_Bid,
       COUNT(b.Bid_ID)   AS Bids,
       MAX(b.Bid_Amount) AS High_Bid
FROM AUCTIONLISTING l
INNER JOIN ARTWORK a ON a.Artwork_ID = l.Artwork_ID
LEFT JOIN BID b      ON b.Listing_ID = l.Listing_ID
GROUP BY l.Listing_ID, a.Title, l.Status, l.Starting_Bid
ORDER BY Bids DESC, High_Bid DESC
LIMIT 15;

-- Q6. SUM, AVG and COUNT: sales revenue for each auction session, highest first.
SELECT s.Session_ID, s.Session_Name,
       COUNT(d.InvoiceDetail_ID)   AS Artworks_Sold,
       SUM(d.Sale_Price)           AS Revenue,
       ROUND(AVG(d.Sale_Price), 2) AS Average_Sale
FROM AUCTIONSESSION s
INNER JOIN INVOICEHEADER h ON h.Session_ID = s.Session_ID
INNER JOIN INVOICEDETAIL d ON d.Invoice_ID = h.Invoice_ID
GROUP BY s.Session_ID, s.Session_Name
ORDER BY Revenue DESC;

-- Q7. GROUP BY with HAVING: average, lowest and highest sale price per genre,
--     only for genres that have sold at least twice.
SELECT a.Genre,
       COUNT(*)                    AS Artworks_Sold,
       ROUND(AVG(d.Sale_Price), 2) AS Average_Price,
       MIN(d.Sale_Price)           AS Lowest_Price,
       MAX(d.Sale_Price)           AS Highest_Price
FROM INVOICEDETAIL d
INNER JOIN ARTWORK a ON a.Artwork_ID = d.Artwork_ID
GROUP BY a.Genre
HAVING COUNT(*) >= 2
ORDER BY Average_Price DESC;

-- Q8. SUM with ORDER BY and LIMIT: the top 5 buyers by total amount won.
SELECT u.User_ID,
       CONCAT(u.First_Name, ' ', u.Last_Name) AS Buyer,
       COUNT(d.InvoiceDetail_ID)              AS Artworks_Won,
       SUM(d.Sale_Price)                      AS Total_Won
FROM `USER` u
INNER JOIN INVOICEHEADER h ON h.Buyer_ID = u.User_ID
INNER JOIN INVOICEDETAIL d ON d.Invoice_ID = h.Invoice_ID
GROUP BY u.User_ID, u.First_Name, u.Last_Name
ORDER BY Total_Won DESC
LIMIT 5;

-- Q9. Subqueries in the FROM clause (derived tables): every invoice that still has money owing,
--     with its total, amount paid and balance. Totals and payments are summed separately first,
--     so an invoice with two payments isn't counted twice.
SELECT h.Invoice_ID,
       CONCAT(u.First_Name, ' ', u.Last_Name) AS Buyer,
       h.Due_Date, h.Payment_Status,
       t.Total,
       COALESCE(p.Paid, 0)                    AS Paid,
       t.Total - COALESCE(p.Paid, 0)          AS Balance
FROM INVOICEHEADER h
INNER JOIN `USER` u ON u.User_ID = h.Buyer_ID
INNER JOIN (SELECT Invoice_ID, SUM(Sale_Price) AS Total
              FROM INVOICEDETAIL GROUP BY Invoice_ID) t ON t.Invoice_ID = h.Invoice_ID
LEFT JOIN  (SELECT Invoice_ID, SUM(Amount_Paid) AS Paid
              FROM PAYMENT GROUP BY Invoice_ID) p       ON p.Invoice_ID = h.Invoice_ID
WHERE t.Total - COALESCE(p.Paid, 0) > 0
ORDER BY h.Due_Date;

-- Q10. LEFT JOIN ... IS NULL: buyer accounts that have never placed a bid.
SELECT u.User_ID, u.Last_Name, u.First_Name, u.Email, u.Account_Status
FROM `USER` u
LEFT JOIN BID b ON b.Buyer_ID = u.User_ID
WHERE u.User_Role = 'Buyer'
  AND b.Bid_ID IS NULL
ORDER BY u.Last_Name, u.First_Name;

-- Q11. Subquery in the SELECT list: each payment method's share of all money collected.
SELECT Payment_Method,
       COUNT(*)         AS Payments,
       SUM(Amount_Paid) AS Total_Collected,
       ROUND(SUM(Amount_Paid) * 100 / (SELECT SUM(Amount_Paid) FROM PAYMENT), 1) AS Percent_Of_All
FROM PAYMENT
GROUP BY Payment_Method
ORDER BY Total_Collected DESC;


-- ============================================================================================
-- ALTER AND UPDATE STATEMENTS: changing the structure, and the data inside it
-- ============================================================================================

-- Q12. ALTER TABLE ... MODIFY COLUMN: change a column's length.
--      Gallery and warehouse names can be long, so widen Location_Name from 100 to 150 characters.
ALTER TABLE LOCATION
MODIFY COLUMN Location_Name VARCHAR(150) NOT NULL;

-- Q13. ALTER TABLE ... ADD COLUMN: give ARTWORK a column for a condition report.
ALTER TABLE ARTWORK
ADD COLUMN Condition_Report VARCHAR(50) NULL;

-- Q14. UPDATE every row (no WHERE): start every artwork's condition report as 'TBD'.
UPDATE ARTWORK
SET Condition_Report = 'TBD';

-- Q15. UPDATE specific records (WHERE): record the condition of one artwork from the data.
UPDATE ARTWORK
SET Condition_Report = 'Excellent'
WHERE Title = 'sit amet sem fusce consequat';

SELECT Artwork_ID, Title, Condition_Report
FROM ARTWORK
WHERE Condition_Report <> 'TBD';

-- Q16. ALTER TABLE ... DROP COLUMN: remove the column again (DROP removes the structure
--      AND the data stored in it).
ALTER TABLE ARTWORK
DROP COLUMN Condition_Report;

-- Q17. ALTER TABLE ... ADD INDEX: speed up looking people up by last name
--      (used by Q3, Q10 and the admin screens).
ALTER TABLE `USER`
ADD INDEX user_last_name_idx (Last_Name);

-- Q18. ALTER TABLE ... ADD CONSTRAINT ... CHECK: a range rule, like the class
--      "Range_Of_Prod_Prices" example. Opening bids must be between $1 and $1,000,000.
ALTER TABLE AUCTIONLISTING
ADD CONSTRAINT Range_Of_Opening_Bids
CHECK (Starting_Bid BETWEEN 1 AND 1000000);

-- Q19. ALTER TABLE ... DROP CONSTRAINT: remove that rule again.
ALTER TABLE AUCTIONLISTING
DROP CONSTRAINT Range_Of_Opening_Bids;


-- ============================================================================================
-- DELETE STATEMENT: removing specific records
-- ============================================================================================

-- Q20. DELETE with WHERE: clear out notifications that were read more than 180 days ago.
--      Without the WHERE clause this would delete EVERY notification.
DELETE FROM NOTIFICATION
WHERE Is_Read = TRUE
  AND Sent_Time < NOW() - INTERVAL 180 DAY;


-- Optional clean-up to return the structure exactly to how it started:
-- ALTER TABLE LOCATION MODIFY COLUMN Location_Name VARCHAR(100) NOT NULL;
-- ALTER TABLE `USER` DROP INDEX user_last_name_idx;
