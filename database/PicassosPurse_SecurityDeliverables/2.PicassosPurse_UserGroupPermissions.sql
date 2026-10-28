USE `defaultdb`;

-- Admins: Total structural and data control
GRANT ALL ON `defaultdb`.* TO 'pp_admin';
GRANT ALTER, DROP ON `defaultdb`.* TO 'pp_admin';

-- PowerUsers: Full CRUD access to all tables, but no structural alterations
GRANT SELECT, INSERT, UPDATE, DELETE ON `defaultdb`.* TO 'pp_poweruser';

-- Managers: Full access to operational tables and specialized views
GRANT SELECT, INSERT, UPDATE, DELETE ON `defaultdb`.`AUCTIONLISTING` TO 'pp_manager';
GRANT SELECT, INSERT, UPDATE, DELETE ON `defaultdb`.`INVOICEHEADER` TO 'pp_manager';
GRANT SELECT ON `defaultdb`.`VW_FinanceInvoiceOverview` TO 'pp_manager';

-- Staff: Access to artwork data and staff-specific views
GRANT SELECT ON `defaultdb`.`ARTWORK` TO 'pp_staff';
GRANT SELECT ON `defaultdb`.`VW_CuratorExhibitionArtworks` TO 'pp_staff';
GRANT SELECT ON `defaultdb`.`VW_StaffAuctionBidSummary` TO 'pp_staff';
GRANT SELECT ON `defaultdb`.`vw_ShippingOrderDetails` TO 'pp_staff';

-- Customers: Strictly limited to public catalog views
GRANT SELECT ON `defaultdb`.`vw_PublicArtworkCatalog` TO 'pp_customer';
GRANT SELECT ON `defaultdb`.`vw_PublicAuctionCatalog` TO 'pp_customer';
GRANT SELECT ON `defaultdb`.`VW_PublicExhibitionSchedule` TO 'pp_customer';

-- Required Demonstration: GRANT then REVOKE
-- Give customers access to the financial overview, then immediately revoke it
GRANT SELECT ON `defaultdb`.`VW_FinanceInvoiceOverview` TO 'pp_customer';
REVOKE SELECT ON `defaultdb`.`VW_FinanceInvoiceOverview` FROM 'pp_customer';