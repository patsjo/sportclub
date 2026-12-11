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
-- #                   USER_ID / OAUTH_ID the login of the  #
-- #                   buyer (Eventor / Google, Facebook),  #
-- #                   the maps are on every device.        #
-- #                   PAYMENT_METHOD SWISH or INVOICE: the #
-- #                   invoice (a PDF made by the browser)  #
-- #                   is mailed to INVOICE_EMAIL           #
-- #                   (INVOICE_SENT_DATE), the admin marks #
-- #                   it paid and mails the download link  #
-- #                   (LINK_SENT_DATE). An unpaid invoice  #
-- #                   order stays until the admin removes  #
-- #                   it.                                  #
-- #                   DELIVERY PDF or PRINT: the club      #
-- #                   prints the maps to PRINT_DATE (the   #
-- #                   buyer can't download them), the      #
-- #                   responsible PRINT_EMAIL gets         #
-- #                   PRINT_MAIL_TEXT once                 #
-- #                   (PRINT_MAIL_SENT_DATE) with a link   #
-- #                   that downloads with PRINT_TOKEN.     #
-- #                   MAP_PACKAGES.PRINT_PRICE is the      #
-- #                   price per runner (NULL = not         #
-- #                   printed), PRINT_DAYS the days before #
-- #                   the training it must be ordered.     #
-- #                   PRINT_STATUS of a printed order:     #
-- #                   ORDERED, PAID, PRINTED or DELIVERED. #
-- # MAP_ORDER_HISTORY every change of PRINT_STATUS, by     #
-- #                   whom (CHANGED_BY_USER_ID NULL = by   #
-- #                   itself, e.g. paid with Swish).       #
-- # MAP_AREAS         the areas of a map (LAYER_ID) with   #
-- #                   the year they are drawn (POLYGON as  #
-- #                   JSON [[lng, lat], ...]), they may    #
-- #                   overlap (the newest year counts):    #
-- #                   the copyright of each page and the   #
-- #                   price of the older maps (setting     #
-- #                   MAP_EXPORT_YEARS).                   #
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
    PRINT_PRICE DECIMAL(10,2) DEFAULT NULL,
    PRINT_DAYS INT UNSIGNED NOT NULL DEFAULT 7,
    PRINT_EMAIL VARCHAR(128) DEFAULT NULL,
    PACKAGE_GROUP VARCHAR(16) NOT NULL DEFAULT 'TRAINING',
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
    OAUTH_ID INT UNSIGNED DEFAULT NULL,
    PAYMENT_METHOD VARCHAR(10) NOT NULL DEFAULT 'SWISH',
    INVOICE_EMAIL VARCHAR(128) DEFAULT NULL,
    INVOICE_DUE_DATE DATE DEFAULT NULL,
    INVOICE_SENT_DATE DATETIME DEFAULT NULL,
    LINK_SENT_DATE DATETIME DEFAULT NULL,
    DELIVERY VARCHAR(10) NOT NULL DEFAULT 'PDF',
    PRINT_DATE DATE DEFAULT NULL,
    PRINT_NAME VARCHAR(100) DEFAULT NULL,
    PRINT_PHONE VARCHAR(32) DEFAULT NULL,
    PRINT_MESSAGE VARCHAR(1000) DEFAULT NULL,
    PRINT_EMAIL VARCHAR(128) DEFAULT NULL,
    PRINT_TOKEN CHAR(32) DEFAULT NULL,
    PRINT_MAIL_TEXT TEXT DEFAULT NULL,
    PRINT_MAIL_SENT_DATE DATETIME DEFAULT NULL,
    PRINT_STATUS VARCHAR(10) DEFAULT NULL,
    DOWNLOADS INT UNSIGNED NOT NULL DEFAULT 0,
    LAST_DOWNLOAD_DATE DATETIME DEFAULT NULL,
    CRE_DATE DATETIME NOT NULL,
    PRIMARY KEY (ORDER_ID),
    INDEX IDX_MAP_ORDERS_STATUS (STATUS, CRE_DATE),
    INDEX IDX_MAP_ORDERS_PACKAGE (PACKAGE_ID),
    INDEX IDX_MAP_ORDERS_COURSE (COURSE_ID),
    INDEX IDX_MAP_ORDERS_SWISH (SWISH_PAYMENT_ID),
    INDEX IDX_MAP_ORDERS_USER (USER_ID),
    INDEX IDX_MAP_ORDERS_OAUTH (OAUTH_ID),
    INDEX IDX_MAP_ORDERS_INVOICE (PAYMENT_METHOD, STATUS),
    INDEX IDX_MAP_ORDERS_INVOICE_EMAIL (INVOICE_EMAIL, CRE_DATE),
    INDEX IDX_MAP_ORDERS_PRINT (DELIVERY, PRINT_DATE)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
