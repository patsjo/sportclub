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
-- #                   small image for the preview).        #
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
    CIRCLE_MM DECIMAL(4,2) NOT NULL DEFAULT 6.00,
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
    OAUTH_ID INT UNSIGNED DEFAULT NULL,
    DOWNLOADS INT UNSIGNED NOT NULL DEFAULT 0,
    LAST_DOWNLOAD_DATE DATETIME DEFAULT NULL,
    CRE_DATE DATETIME NOT NULL,
    PRIMARY KEY (ORDER_ID),
    INDEX IDX_MAP_ORDERS_STATUS (STATUS, CRE_DATE),
    INDEX IDX_MAP_ORDERS_PACKAGE (PACKAGE_ID),
    INDEX IDX_MAP_ORDERS_COURSE (COURSE_ID),
    INDEX IDX_MAP_ORDERS_SWISH (SWISH_PAYMENT_ID),
    INDEX IDX_MAP_ORDERS_USER (USER_ID),
    INDEX IDX_MAP_ORDERS_OAUTH (OAUTH_ID)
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
