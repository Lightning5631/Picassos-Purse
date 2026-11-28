-- 2_PicassosPurse_UDF_CreateView
-- Pt9: a VIEW that uses the User-Defined Function from script 1.
--
-- vw_OpenLotMinimumBids lists every lot that is still up for auction with its artwork, artist,
-- session, opening bid, number of bids, current high bid, and the result of fn_MinimumNextBid:
-- the lowest bid a buyer could place right now. Bidders and staff can read the next acceptable
-- bid for every open lot without knowing the increment rules.
--
-- A view stores no data of its own; it is a saved SELECT that runs against the live tables.
-- Views can't be sorted directly, so script 3 sorts with ORDER BY when it selects from it.
--
-- Run after script 1 (the view calls fn_MinimumNextBid).

USE `defaultdb`;

CREATE OR REPLACE VIEW vw_OpenLotMinimumBids AS
SELECT l.Listing_ID                                                   AS Lot,
       a.Title                                                        AS Artwork,
       ar.Name                                                        AS Artist,
       s.Session_Name                                                 AS Session,
       s.End_Time                                                     AS Closes,
       l.Starting_Bid                                                 AS Opening_Bid,
       (SELECT COUNT(*) FROM BID b WHERE b.Listing_ID = l.Listing_ID)        AS Bids,
       (SELECT MAX(b.Bid_Amount) FROM BID b WHERE b.Listing_ID = l.Listing_ID) AS High_Bid,
       fn_MinimumNextBid(l.Listing_ID)                                AS Minimum_Next_Bid
FROM AUCTIONLISTING l
INNER JOIN ARTWORK a        ON a.Artwork_ID = l.Artwork_ID
INNER JOIN ARTIST ar        ON ar.Artist_ID = a.Artist_ID
INNER JOIN AUCTIONSESSION s ON s.Session_ID = l.Session_ID
WHERE l.Status = 'Active';
