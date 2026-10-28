USE `defaultdb`;

-- Create 5 Roles
CREATE ROLE IF NOT EXISTS 'pp_admin', 'pp_poweruser', 'pp_manager', 'pp_staff', 'pp_customer';

-- Create 10 Users with forced password change on first access
CREATE USER IF NOT EXISTS 'luis_admin'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;
CREATE USER IF NOT EXISTS 'donovan_admin'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;
CREATE USER IF NOT EXISTS 'poweruser1'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;
CREATE USER IF NOT EXISTS 'manager1'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;
CREATE USER IF NOT EXISTS 'staff1'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;
CREATE USER IF NOT EXISTS 'staff2'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;
CREATE USER IF NOT EXISTS 'customer1'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;
CREATE USER IF NOT EXISTS 'customer2'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;
CREATE USER IF NOT EXISTS 'customer3'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;
CREATE USER IF NOT EXISTS 'customer4'@'%' IDENTIFIED BY '12345678' PASSWORD EXPIRE;

-- Assign Users to Roles
GRANT 'pp_admin' TO 'luis_admin'@'%', 'donovan_admin'@'%';
GRANT 'pp_poweruser' TO 'poweruser1'@'%';
GRANT 'pp_manager' TO 'manager1'@'%';
GRANT 'pp_staff' TO 'staff1'@'%', 'staff2'@'%';
GRANT 'pp_customer' TO 'customer1'@'%', 'customer2'@'%', 'customer3'@'%', 'customer4'@'%';

-- Activate roles on login
SET DEFAULT ROLE ALL TO 
    'luis_admin'@'%', 'donovan_admin'@'%', 'poweruser1'@'%', 'manager1'@'%', 
    'staff1'@'%', 'staff2'@'%', 'customer1'@'%', 'customer2'@'%', 
    'customer3'@'%', 'customer4'@'%';