-- 2. PicassosPurse_UserGroupPermissions
USE `defaultdb`;

GRANT ALL PRIVILEGES ON `defaultdb`.* TO 'pp_admin';

-- Auction staff: run sessions/listings and inspect bid records.
GRANT SELECT ON `defaultdb`.`LOCATION` TO 'pp_auction_staff';
GRANT SELECT ON `defaultdb`.`ARTIST` TO 'pp_auction_staff';
GRANT SELECT ON `defaultdb`.`ARTWORK` TO 'pp_auction_staff';
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`AUCTIONSESSION` TO 'pp_auction_staff';
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`AUCTIONLISTING` TO 'pp_auction_staff';
GRANT SELECT ON `defaultdb`.`BID` TO 'pp_auction_staff';

-- Curator: manage artist details, artwork, and exhibition assignments.
GRANT SELECT ON `defaultdb`.`LOCATION` TO 'pp_curator';
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`ARTIST` TO 'pp_curator';
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`ARTWORK` TO 'pp_curator';
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`EXHIBITION` TO 'pp_curator';
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`EXHIBITIONARTWORK` TO 'pp_curator';

-- Finance staff: handle invoices and payments.
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`INVOICEHEADER` TO 'pp_finance';
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`INVOICEDETAIL` TO 'pp_finance';
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`PAYMENT` TO 'pp_finance';

-- Shipping staff: update deliveries.
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`SHIPPING` TO 'pp_shipping';

-- Application service backend.
GRANT SELECT ON `defaultdb`.`LOCATION` TO 'pp_application';
GRANT SELECT ON `defaultdb`.`AUCTIONSESSION` TO 'pp_application';
GRANT SELECT ON `defaultdb`.`ARTWORK` TO 'pp_application';
GRANT SELECT, INSERT ON `defaultdb`.`USER` TO 'pp_application';
GRANT UPDATE (`Email`, `Password_Hash`, `First_Name`, `Last_Name`, `Phone`, `Location_ID`) ON `defaultdb`.`USER` TO 'pp_application';
GRANT SELECT, INSERT, UPDATE ON `defaultdb`.`AUCTIONLISTING` TO 'pp_application';
GRANT SELECT, INSERT ON `defaultdb`.`BID` TO 'pp_application';
GRANT SELECT, INSERT, DELETE ON `defaultdb`.`WATCHLIST` TO 'pp_application';
GRANT SELECT, INSERT ON `defaultdb`.`NOTIFICATION` TO 'pp_application';
GRANT UPDATE (`Is_Read`) ON `defaultdb`.`NOTIFICATION` TO 'pp_application';
GRANT SELECT ON `defaultdb`.`INVOICEHEADER` TO 'pp_application';
GRANT SELECT ON `defaultdb`.`INVOICEDETAIL` TO 'pp_application';
GRANT SELECT ON `defaultdb`.`PAYMENT` TO 'pp_application';
GRANT SELECT ON `defaultdb`.`SHIPPING` TO 'pp_application';