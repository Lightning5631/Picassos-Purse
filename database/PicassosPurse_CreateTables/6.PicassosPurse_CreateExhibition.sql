CREATE TABLE EXHIBITION (
    Exhibition_ID INT AUTO_INCREMENT PRIMARY KEY,
    Exhibition_Name VARCHAR(255) NOT NULL,
    Location_ID INT NOT NULL,
    Start_Date DATETIME NOT NULL,
    End_Date DATETIME,
    INDEX start_date_idx (Start_Date), 
    FOREIGN KEY (Location_ID) REFERENCES LOCATION(Location_ID)
) AUTO_INCREMENT = 600;