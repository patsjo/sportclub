-- ##########################################################
-- # Buy the map as a PDF, paid with Swish (see README      #
-- # "Buy maps"). A Swish payment is for an invoice or for  #
-- # a bought map (MAP_ORDER_ID), and the buyer of a map    #
-- # doesn't need to be logged in (USER_ID NULL).           #
-- ##########################################################

SET FOREIGN_KEY_CHECKS = 0;
ALTER TABLE SWISH_PAYMENTS
    MODIFY INVOICE_ID INT UNSIGNED DEFAULT NULL,
    MODIFY USER_ID INT UNSIGNED DEFAULT NULL,
    ADD COLUMN MAP_ORDER_ID INT UNSIGNED DEFAULT NULL AFTER INVOICE_ID,
    ADD INDEX IDX_SWISH_PAYMENTS_MAP_ORDER (MAP_ORDER_ID, STATUS);
SET FOREIGN_KEY_CHECKS = 1;

-- ##########################################################
-- # Buy the map as a PDF (mapExport/mapExport.php), paid   #
-- # with Swish (SWISH_PAYMENTS.MAP_ORDER_ID). Run after    #
-- # invoiceTables.sql.                                     #
-- # MAP_PACKAGES      the training packages, with their    #
-- #                   map (LAYER_ID), scale and prices     #
-- #                   (JSON, as the setting                #
-- #                   MAP_EXPORT_PRICES of the map without #
-- #                   a course, that also has the zoom     #
-- #                   levels of the qualities).            #
-- # MAP_PACKAGE_COURSES  the courses, SOURCE_TYPE XML      #
-- #                   (IOF XML 3.0, CONTROLS as JSON with  #
-- #                   lng/lat) or PNG (a georeferenced PNG #
-- #                   in Google Mercator, IMAGE_LEFT/TOP   #
-- #                   the upper left corner, OVERVIEW a    #
-- #                   small image for the preview) or SVG  #
-- #                   (an OCAD course, CONTROLS as JSON    #
-- #                   with the origin in Google Mercator   #
-- #                   and the parts, a new map after each  #
-- #                   map exchange, with their extent,     #
-- #                   SVG in meters from the origin and    #
-- #                   control description, and the layouts #
-- #                   (scale, paper, orientation, pages)). #
-- # MAP_PACKAGE_COURSE_IMAGES  the PNG in pieces of at     #
-- #                   most 1024 x 1024 pixels (X0, Y0 the  #
-- #                   pixel of the upper left corner).     #
-- # MAP_ORDERS        what is bought, PARAMETERS (JSON)    #
-- #                   makes the PDF again. STATUS UNPAID,  #
-- #                   PAID, FREE or ADMIN (taken by an     #
-- #                   administrator without paying).       #
-- #                   ORDER_TOKEN is the                   #
-- #                   secret of the buyer to download.     #
-- ##########################################################

CREATE TABLE IF NOT EXISTS MAP_PACKAGES
(
    PACKAGE_ID INT UNSIGNED NOT NULL AUTO_INCREMENT,
    TITLE VARCHAR(128) NOT NULL,
    DESCRIPTION VARCHAR(1024) DEFAULT NULL,
    LAYER_ID VARCHAR(64) DEFAULT NULL,
    MAP_SCALE INT UNSIGNED NOT NULL DEFAULT 10000,
    CIRCLE_MM DECIMAL(4,2) NOT NULL DEFAULT 5.00,
    PRICES TEXT NOT NULL,
    ACTIVE TINYINT(1) NOT NULL DEFAULT 1,
    SORT_ORDER INT NOT NULL DEFAULT 0,
    CRE_BY_USER_ID INT UNSIGNED NOT NULL,
    CRE_DATE DATETIME NOT NULL,
    MOD_DATE DATETIME NOT NULL,
    PRIMARY KEY (PACKAGE_ID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS MAP_PACKAGE_COURSES
(
    COURSE_ID INT UNSIGNED NOT NULL AUTO_INCREMENT,
    PACKAGE_ID INT UNSIGNED NOT NULL,
    NAME VARCHAR(128) NOT NULL,
    DIFFICULTY VARCHAR(16) DEFAULT NULL,
    SOURCE_TYPE VARCHAR(8) NOT NULL,
    COURSE_LENGTH INT UNSIGNED DEFAULT NULL,
    CLIMB INT UNSIGNED DEFAULT NULL,
    CONTROLS MEDIUMTEXT DEFAULT NULL,
    IMAGE_LEFT DOUBLE DEFAULT NULL,
    IMAGE_TOP DOUBLE DEFAULT NULL,
    IMAGE_PIXEL_SIZE DOUBLE DEFAULT NULL,
    IMAGE_WIDTH INT UNSIGNED DEFAULT NULL,
    IMAGE_HEIGHT INT UNSIGNED DEFAULT NULL,
    OVERVIEW MEDIUMBLOB DEFAULT NULL,
    XMIN DOUBLE DEFAULT NULL,
    YMIN DOUBLE DEFAULT NULL,
    XMAX DOUBLE DEFAULT NULL,
    YMAX DOUBLE DEFAULT NULL,
    SORT_ORDER INT NOT NULL DEFAULT 0,
    COMPLETE TINYINT(1) NOT NULL DEFAULT 1,
    CRE_DATE DATETIME NOT NULL,
    PRIMARY KEY (COURSE_ID),
    INDEX IDX_MAP_PACKAGE_COURSES_PACKAGE (PACKAGE_ID, SORT_ORDER),
    CONSTRAINT FK_MAP_PACKAGE_COURSES_PACKAGE FOREIGN KEY (PACKAGE_ID)
    REFERENCES MAP_PACKAGES(PACKAGE_ID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS MAP_PACKAGE_COURSE_IMAGES
(
    COURSE_ID INT UNSIGNED NOT NULL,
    X0 INT UNSIGNED NOT NULL,
    Y0 INT UNSIGNED NOT NULL,
    WIDTH INT UNSIGNED NOT NULL,
    HEIGHT INT UNSIGNED NOT NULL,
    IMAGE MEDIUMBLOB NOT NULL,
    PRIMARY KEY (COURSE_ID, X0, Y0),
    CONSTRAINT FK_MAP_PACKAGE_COURSE_IMAGES_COURSE FOREIGN KEY (COURSE_ID)
    REFERENCES MAP_PACKAGE_COURSES(COURSE_ID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS MAP_ORDERS
(
    ORDER_ID INT UNSIGNED NOT NULL AUTO_INCREMENT,
    ORDER_TOKEN CHAR(32) NOT NULL,
    PACKAGE_ID INT UNSIGNED DEFAULT NULL,
    COURSE_ID INT UNSIGNED DEFAULT NULL,
    TITLE VARCHAR(255) NOT NULL,
    PARAMETERS TEXT NOT NULL,
    PAGES INT UNSIGNED NOT NULL,
    COPIES INT UNSIGNED NOT NULL,
    AMOUNT DECIMAL(10,2) NOT NULL,
    STATUS VARCHAR(10) NOT NULL DEFAULT 'UNPAID',
    PAID_AMOUNT DECIMAL(10,2) NOT NULL DEFAULT 0,
    PAID_DATE DATETIME DEFAULT NULL,
    SWISH_PAYMENT_ID CHAR(32) DEFAULT NULL,
    USER_ID INT UNSIGNED DEFAULT NULL,
    DOWNLOADS INT UNSIGNED NOT NULL DEFAULT 0,
    LAST_DOWNLOAD_DATE DATETIME DEFAULT NULL,
    CRE_DATE DATETIME NOT NULL,
    PRIMARY KEY (ORDER_ID),
    INDEX IDX_MAP_ORDERS_STATUS (STATUS, CRE_DATE),
    INDEX IDX_MAP_ORDERS_PACKAGE (PACKAGE_ID),
    INDEX IDX_MAP_ORDERS_COURSE (COURSE_ID),
    INDEX IDX_MAP_ORDERS_SWISH (SWISH_PAYMENT_ID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ##########################################################
-- # The maps of the person on every device: the login of   #
-- # the buyer, also Google/Facebook without a member       #
-- # (OAUTH_ID). When the patch was run before this was     #
-- # added, run only this part.                             #
-- ##########################################################

ALTER TABLE MAP_ORDERS
    ADD COLUMN OAUTH_ID INT UNSIGNED DEFAULT NULL AFTER USER_ID,
    ADD INDEX IDX_MAP_ORDERS_USER (USER_ID),
    ADD INDEX IDX_MAP_ORDERS_OAUTH (OAUTH_ID);

-- ##########################################################
-- # The member marks the invoice as handled, paid on or a  #
-- # payment registered in the bank for MEMBER_HANDLED_DATE #
-- # (see invoiceTables.sql). When the patch was run before #
-- # this was added, run only this part.                    #
-- ##########################################################

ALTER TABLE INVOICES
    ADD COLUMN MEMBER_HANDLED_DATE DATE DEFAULT NULL AFTER LAST_REMINDER_DATE,
    ADD COLUMN MEMBER_HANDLED_COMMENT VARCHAR(255) DEFAULT NULL AFTER MEMBER_HANDLED_DATE,
    ADD COLUMN MEMBER_HANDLED_BY_USER_ID INT UNSIGNED DEFAULT NULL AFTER MEMBER_HANDLED_COMMENT,
    ADD COLUMN MEMBER_HANDLED_TIME DATETIME DEFAULT NULL AFTER MEMBER_HANDLED_BY_USER_ID;

-- ##########################################################
-- # The areas of the maps with the year they are drawn     #
-- # (the copyright "© club 2008–2024" of each page and the #
-- # price of the older maps, see mapExportTables.sql).     #
-- # When the patch was run before this was added, run only #
-- # this part.                                             #
-- ##########################################################

CREATE TABLE IF NOT EXISTS MAP_AREAS
(
    AREA_ID INT UNSIGNED NOT NULL AUTO_INCREMENT,
    LAYER_ID VARCHAR(64) NOT NULL,
    NAME VARCHAR(128) DEFAULT NULL,
    MAP_YEAR SMALLINT UNSIGNED NOT NULL,
    POLYGON MEDIUMTEXT NOT NULL,
    XMIN DOUBLE NOT NULL,
    YMIN DOUBLE NOT NULL,
    XMAX DOUBLE NOT NULL,
    YMAX DOUBLE NOT NULL,
    CRE_DATE DATETIME NOT NULL,
    MOD_DATE DATETIME NOT NULL,
    PRIMARY KEY (AREA_ID),
    INDEX IDX_MAP_AREAS_LAYER (LAYER_ID, MAP_YEAR)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ##########################################################
-- # The economy responsible changes the amount of an       #
-- # invoice, the old and new amount in the history (see    #
-- # invoiceTables.sql). When the patch was run before this #
-- # was added, run only this part.                         #
-- ##########################################################

ALTER TABLE INVOICE_HISTORY
    ADD COLUMN OLD_AMOUNT DECIMAL(10,2) DEFAULT NULL AFTER NEW_PAID_AMOUNT,
    ADD COLUMN NEW_AMOUNT DECIMAL(10,2) DEFAULT NULL AFTER OLD_AMOUNT;

-- ##########################################################
-- # MAP_ADS   the advertisements of the club (PNG or JPEG, #
-- #           at most 5 MB), the admin drags them to the   #
-- #           pages of the OCAD courses (the layouts in    #
-- #           MAP_PACKAGE_COURSES.CONTROLS have their      #
-- #           AD_ID, place, size and rotation)             #
-- ##########################################################

CREATE TABLE IF NOT EXISTS MAP_ADS
(
    AD_ID INT UNSIGNED NOT NULL AUTO_INCREMENT,
    TITLE VARCHAR(128) NOT NULL,
    MIME VARCHAR(16) NOT NULL,
    WIDTH INT UNSIGNED NOT NULL,
    HEIGHT INT UNSIGNED NOT NULL,
    IMAGE MEDIUMBLOB NOT NULL,
    CRE_DATE DATETIME NOT NULL,
    PRIMARY KEY (AD_ID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ##########################################################
-- # The map paid with an invoice: the invoice is mailed to #
-- # INVOICE_EMAIL, the admin marks it paid and mails the   #
-- # download link (see mapExportTables.sql). When the      #
-- # patch was run before this was added, run only this     #
-- # part.                                                  #
-- ##########################################################

ALTER TABLE MAP_ORDERS
    ADD COLUMN PAYMENT_METHOD VARCHAR(10) NOT NULL DEFAULT 'SWISH' AFTER OAUTH_ID,
    ADD COLUMN INVOICE_EMAIL VARCHAR(128) DEFAULT NULL AFTER PAYMENT_METHOD,
    ADD COLUMN INVOICE_DUE_DATE DATE DEFAULT NULL AFTER INVOICE_EMAIL,
    ADD COLUMN INVOICE_SENT_DATE DATETIME DEFAULT NULL AFTER INVOICE_DUE_DATE,
    ADD COLUMN LINK_SENT_DATE DATETIME DEFAULT NULL AFTER INVOICE_SENT_DATE,
    ADD INDEX IDX_MAP_ORDERS_INVOICE (PAYMENT_METHOD, STATUS),
    ADD INDEX IDX_MAP_ORDERS_INVOICE_EMAIL (INVOICE_EMAIL, CRE_DATE);

-- ##########################################################
-- # The map printed by the club (DELIVERY PRINT): the      #
-- # price per runner, the days before the training and the #
-- # responsible of each package (the map without a course  #
-- # has them in the setting MAP_EXPORT_PRINT), the date,   #
-- # the contact and the mail to the responsible of the     #
-- # order (see mapExportTables.sql). When the patch was    #
-- # run before this was added, run only this part.         #
-- ##########################################################

ALTER TABLE MAP_PACKAGES
    ADD COLUMN PRINT_PRICE DECIMAL(10,2) DEFAULT NULL AFTER PRICES,
    ADD COLUMN PRINT_DAYS INT UNSIGNED NOT NULL DEFAULT 7 AFTER PRINT_PRICE,
    ADD COLUMN PRINT_EMAIL VARCHAR(128) DEFAULT NULL AFTER PRINT_DAYS;

ALTER TABLE MAP_ORDERS
    ADD COLUMN DELIVERY VARCHAR(10) NOT NULL DEFAULT 'PDF' AFTER LINK_SENT_DATE,
    ADD COLUMN PRINT_DATE DATE DEFAULT NULL AFTER DELIVERY,
    ADD COLUMN PRINT_NAME VARCHAR(100) DEFAULT NULL AFTER PRINT_DATE,
    ADD COLUMN PRINT_PHONE VARCHAR(32) DEFAULT NULL AFTER PRINT_NAME,
    ADD COLUMN PRINT_MESSAGE VARCHAR(1000) DEFAULT NULL AFTER PRINT_PHONE,
    ADD COLUMN PRINT_EMAIL VARCHAR(128) DEFAULT NULL AFTER PRINT_MESSAGE,
    ADD COLUMN PRINT_TOKEN CHAR(32) DEFAULT NULL AFTER PRINT_EMAIL,
    ADD COLUMN PRINT_MAIL_TEXT TEXT DEFAULT NULL AFTER PRINT_TOKEN,
    ADD COLUMN PRINT_MAIL_SENT_DATE DATETIME DEFAULT NULL AFTER PRINT_MAIL_TEXT,
    ADD INDEX IDX_MAP_ORDERS_PRINT (DELIVERY, PRINT_DATE);

-- ##########################################################
-- # The status of a printed map (PRINT_STATUS: ORDERED,    #
-- # PAID, PRINTED or DELIVERED), set by the admin, and     #
-- # every change of it by whom (MAP_ORDER_HISTORY, see     #
-- # mapExportTables.sql). When the patch was run before    #
-- # this was added, run only this part.                    #
-- ##########################################################

ALTER TABLE MAP_ORDERS
    ADD COLUMN PRINT_STATUS VARCHAR(10) DEFAULT NULL AFTER PRINT_MAIL_SENT_DATE;

CREATE TABLE IF NOT EXISTS MAP_ORDER_HISTORY
(
    HISTORY_ID INT UNSIGNED NOT NULL AUTO_INCREMENT,
    ORDER_ID INT UNSIGNED NOT NULL,
    OLD_STATUS VARCHAR(10) DEFAULT NULL,
    NEW_STATUS VARCHAR(10) NOT NULL,
    CHANGED_BY_USER_ID INT UNSIGNED DEFAULT NULL,
    CRE_DATE DATETIME NOT NULL,
    PRIMARY KEY (HISTORY_ID),
    INDEX IDX_MAP_ORDER_HISTORY_ORDER (ORDER_ID),
    CONSTRAINT FK_MAP_ORDER_HISTORY_ORDER FOREIGN KEY (ORDER_ID)
    REFERENCES MAP_ORDERS(ORDER_ID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ##########################################################
-- # The group of a package in the shop (PACKAGE_GROUP:     #
-- # TRAINING = training packages, OLD_EVENT = older        #
-- # ranking events). When the patch was run before this    #
-- # was added, run only this part.                         #
-- ##########################################################

ALTER TABLE MAP_PACKAGES
    ADD COLUMN PACKAGE_GROUP VARCHAR(16) NOT NULL DEFAULT 'TRAINING' AFTER PRINT_EMAIL;

-- ##########################################################
-- # The payers outside the family, found when the payments #
-- # of the invoices are registered from an export of the   #
-- # accounting system (INVOICE_PAYERS, see                 #
-- # invoiceTables.sql, the export itself isn't saved), and #
-- # when the invoice was emailed (EMAIL_SENT_DATE). When   #
-- # the patch was run before this was added, run only this #
-- # part.                                                  #
-- ##########################################################

ALTER TABLE INVOICES
    ADD COLUMN EMAIL_SENT_DATE DATETIME DEFAULT NULL AFTER LAST_REMINDER_DATE;

-- INVOICE_PAYERS: someone outside the family who pays for the recipient (a user, a competitor or a family), e.g. a
-- grandparent. Saved when such a payment is registered, the payments of the name match the recipient next time.
CREATE TABLE IF NOT EXISTS INVOICE_PAYERS
(
    PAYER_ID INT UNSIGNED NOT NULL AUTO_INCREMENT,
    PAYER_NAME VARCHAR(128) NOT NULL,
    USER_ID INT UNSIGNED DEFAULT NULL,
    COMPETITOR_ID INT UNSIGNED DEFAULT NULL,
    FAMILY_ID INT UNSIGNED DEFAULT NULL,
    CRE_BY_USER_ID INT UNSIGNED NOT NULL,
    CRE_DATE DATETIME NOT NULL,
    PRIMARY KEY (PAYER_ID),
    INDEX IDX_INVOICE_PAYERS_NAME (PAYER_NAME)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
