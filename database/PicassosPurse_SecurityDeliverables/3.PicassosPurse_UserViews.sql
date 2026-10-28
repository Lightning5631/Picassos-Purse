USE `defaultdb`;

-- 1. Public Artwork Catalog
CREATE OR REPLACE SQL SECURITY DEFINER VIEW vw_PublicArtworkCatalog AS
SELECT a.Artwork_ID, a.Title, ar.Name AS Artist_Name, a.Genre, a.Year_Created, a.Medium
FROM ARTWORK AS a
INNER JOIN ARTIST AS ar ON a.Artist_ID = ar.Artist_ID;

-- 2. Public Auction Catalog
CREATE OR REPLACE SQL SECURITY DEFINER VIEW vw_PublicAuctionCatalog AS
SELECT l.Listing_ID, a.Title AS Artwork_Title, ar.Name AS Artist_Name, s.Session_Name, s.Start_Time, s.End_Time, l.Starting_Bid, l.Status AS Listing_Status
FROM AUCTIONLISTING AS l
INNER JOIN ARTWORK AS a ON l.Artwork_ID = a.Artwork_ID
INNER JOIN ARTIST AS ar ON a.Artist_ID = ar.Artist_ID
INNER JOIN AUCTIONSESSION AS s ON l.Session_ID = s.Session_ID
WHERE l.Status <> 'Cancelled';

-- 3. Public Exhibition Schedule
CREATE OR REPLACE SQL SECURITY DEFINER VIEW VW_PublicExhibitionSchedule AS
SELECT e.Exhibition_ID, e.Exhibition_Name, loc.Location_Name, loc.City, loc.State, e.Start_Date, e.End_Date
FROM EXHIBITION AS e
INNER JOIN LOCATION AS loc ON e.Location_ID = loc.Location_ID;

-- 4. Curator Exhibition Artworks
CREATE OR REPLACE SQL SECURITY DEFINER VIEW VW_CuratorExhibitionArtworks AS
SELECT e.Exhibition_Name, a.Artwork_ID, a.Title AS Artwork_Title, ar.Name AS Artist_Name, ea.Display_Section
FROM EXHIBITIONARTWORK AS ea
INNER JOIN EXHIBITION AS e ON ea.Exhibition_ID = e.Exhibition_ID
INNER JOIN ARTWORK AS a ON ea.Artwork_ID = a.Artwork_ID
INNER JOIN ARTIST AS ar ON a.Artist_ID = ar.Artist_ID;

-- 5. Auction Staff Bid Summary
CREATE OR REPLACE SQL SECURITY DEFINER VIEW VW_StaffAuctionBidSummary AS
SELECT l.Listing_ID, a.Title AS Artwork_Title, s.Session_Name, l.Starting_Bid, COUNT(b.Bid_ID) AS Number_Of_Bids, MAX(b.Bid_Amount) AS Highest_Bid
FROM AUCTIONLISTING AS l
INNER JOIN ARTWORK AS a ON l.Artwork_ID = a.Artwork_ID
INNER JOIN AUCTIONSESSION AS s ON l.Session_ID = s.Session_ID
LEFT JOIN BID AS b ON b.Listing_ID = l.Listing_ID
GROUP BY l.Listing_ID, a.Title, s.Session_Name, l.Starting_Bid;

-- 6. Finance Invoice Overview
CREATE OR REPLACE SQL SECURITY DEFINER VIEW VW_FinanceInvoiceOverview AS
SELECT i.Invoice_ID, CONCAT(u.First_Name, ' ', u.Last_Name) AS Buyer_Name, u.Email AS Buyer_Email, i.Invoice_Date, i.Due_Date, i.Payment_Status,
    COALESCE(d.Invoice_Total, 0.00) AS Invoice_Total, COALESCE(p.Total_Paid, 0.00) AS Total_Paid,
    COALESCE(d.Invoice_Total, 0.00) - COALESCE(p.Total_Paid, 0.00) AS Balance_Due
FROM INVOICEHEADER AS i
INNER JOIN USER AS u ON i.Buyer_ID = u.User_ID
LEFT JOIN (SELECT Invoice_ID, SUM(Sale_Price) AS Invoice_Total FROM INVOICEDETAIL GROUP BY Invoice_ID) AS d ON i.Invoice_ID = d.Invoice_ID
LEFT JOIN (SELECT Invoice_ID, SUM(Amount_Paid) AS Total_Paid FROM PAYMENT GROUP BY Invoice_ID) AS p ON i.Invoice_ID = p.Invoice_ID;

-- 7. Shipping Order Details
CREATE OR REPLACE SQL SECURITY DEFINER VIEW vw_ShippingOrderDetails AS
SELECT sh.Shipping_ID, sh.Invoice_ID, CONCAT(u.First_Name, ' ', u.Last_Name) AS Buyer_Name, u.Email AS Buyer_Email, u.Phone AS Buyer_Phone, loc.Address_Line AS Delivery_Address, loc.City AS Delivery_City, loc.State AS Delivery_State, loc.Zipcode AS Delivery_Zipcode, sh.Carrier, sh.Tracking_Number, sh.Shipping_Status
FROM SHIPPING AS sh
INNER JOIN INVOICEHEADER AS i ON sh.Invoice_ID = i.Invoice_ID
INNER JOIN USER AS u ON i.Buyer_ID = u.User_ID
INNER JOIN LOCATION AS loc ON sh.Location_ID = loc.Location_ID;