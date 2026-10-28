-- 1. PicassosPurse_UserGroupCreation
USE `defaultdb`;

CREATE ROLE IF NOT EXISTS
    'pp_admin',
    'pp_auction_staff',
    'pp_curator',
    'pp_finance',
    'pp_shipping',
    'pp_buyer',
    'pp_seller',
    'pp_application';

-- @'%' allows remote connection to the Aiven cloud instance
CREATE USER IF NOT EXISTS 'pp_admin_demo'@'%' IDENTIFIED BY 'ChangeMe_Admin_2026!';
CREATE USER IF NOT EXISTS 'pp_auction_demo'@'%' IDENTIFIED BY 'ChangeMe_Auction_2026!';
CREATE USER IF NOT EXISTS 'pp_curator_demo'@'%' IDENTIFIED BY 'ChangeMe_Curator_2026!';
CREATE USER IF NOT EXISTS 'pp_finance_demo'@'%' IDENTIFIED BY 'ChangeMe_Finance_2026!';
CREATE USER IF NOT EXISTS 'pp_shipping_demo'@'%' IDENTIFIED BY 'ChangeMe_Shipping_2026!';
CREATE USER IF NOT EXISTS 'pp_buyer_demo'@'%' IDENTIFIED BY 'ChangeMe_Buyer_2026!';
CREATE USER IF NOT EXISTS 'pp_seller_demo'@'%' IDENTIFIED BY 'ChangeMe_Seller_2026!';
CREATE USER IF NOT EXISTS 'pp_app_service'@'%' IDENTIFIED BY 'ChangeMe_Service_2026!';

ALTER USER 'pp_admin_demo'@'%' PASSWORD EXPIRE;
ALTER USER 'pp_auction_demo'@'%' PASSWORD EXPIRE;
ALTER USER 'pp_curator_demo'@'%' PASSWORD EXPIRE;
ALTER USER 'pp_finance_demo'@'%' PASSWORD EXPIRE;
ALTER USER 'pp_shipping_demo'@'%' PASSWORD EXPIRE;
ALTER USER 'pp_buyer_demo'@'%' PASSWORD EXPIRE;
ALTER USER 'pp_seller_demo'@'%' PASSWORD EXPIRE;
ALTER USER 'pp_app_service'@'%' PASSWORD EXPIRE;

GRANT 'pp_admin'         TO 'pp_admin_demo'@'%';
GRANT 'pp_auction_staff' TO 'pp_auction_demo'@'%';
GRANT 'pp_curator'       TO 'pp_curator_demo'@'%';
GRANT 'pp_finance'       TO 'pp_finance_demo'@'%';
GRANT 'pp_shipping'      TO 'pp_shipping_demo'@'%';
GRANT 'pp_buyer'         TO 'pp_buyer_demo'@'%';
GRANT 'pp_seller'        TO 'pp_seller_demo'@'%';
GRANT 'pp_application'   TO 'pp_app_service'@'%';

SET DEFAULT ROLE 'pp_admin'         TO 'pp_admin_demo'@'%';
SET DEFAULT ROLE 'pp_auction_staff' TO 'pp_auction_demo'@'%';
SET DEFAULT ROLE 'pp_curator'       TO 'pp_curator_demo'@'%';
SET DEFAULT ROLE 'pp_finance'       TO 'pp_finance_demo'@'%';
SET DEFAULT ROLE 'pp_shipping'      TO 'pp_shipping_demo'@'%';
SET DEFAULT ROLE 'pp_buyer'         TO 'pp_buyer_demo'@'%';
SET DEFAULT ROLE 'pp_seller'        TO 'pp_seller_demo'@'%';
SET DEFAULT ROLE 'pp_application'   TO 'pp_app_service'@'%';