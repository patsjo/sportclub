-- ###########################################################
-- # File:    eventmap.sql                                    #
-- # -------------------------------------------------------- #
-- # All club events shown on the EventMap, both legacy       #
-- # (pre-Eventor, entered by hand) and events synced from    #
-- # Eventor. SOURCE distinguishes them.                      #
-- ###########################################################

CREATE TABLE IF NOT EXISTS EVENTMAP_EVENTS (
  EVENT_ID            VARCHAR(40)   NOT NULL,                 -- Eventor EventId, or club-defined id for legacy ("legacy-1998-vinter")
  SOURCE              VARCHAR(10)   NOT NULL DEFAULT 'legacy',-- 'eventor' | 'legacy'
  NAME                VARCHAR(255)  NOT NULL,
  EVENT_DATE          DATE          NULL,                    -- yyyy-mm-dd
  CLASSIFICATION_ID   VARCHAR(4)    NULL,                    -- 1..6 (Eventor EventClassificationId scale)
  LONGITUDE           DECIMAL(11,7) NOT NULL,                -- WGS-84 lon (x)
  LATITUDE            DECIMAL(10,7) NOT NULL,                -- WGS-84 lat (y)
  START_COUNT         INT           NULL,                    -- number of starters (optional)
  URL                 VARCHAR(500)  NULL,                    -- link to the event (Eventor page, result page, ...)
  ORDER_BY            INT           NOT NULL DEFAULT 0,
  EVENT_STATUS        VARCHAR(4)    NULL,                    -- 1..12 (Eventor Status scale)
  PLACE               VARCHAR(255)  NULL,                    -- shown on the page of the event
  DESCRIPTION         MEDIUMTEXT    NULL,                    -- the text on the page of the event, HTML from the editor of the web pages
  LINKS               TEXT          NULL,                    -- JSON: [{"name": "Resultat", "url": "https://..."}]
  PRIMARY KEY (EVENT_ID, SOURCE),
  INDEX IDX_EVENTMAP_SOURCE (SOURCE)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The sections of the web page that an event is shown in, one row for each
CREATE TABLE IF NOT EXISTS EVENTMAP_SECTIONS (
  EVENT_ID            VARCHAR(40)   NOT NULL,
  SOURCE              VARCHAR(10)   NOT NULL,
  ORDER_FIELD         INT           NOT NULL DEFAULT 0,
  MENU_PATH           VARCHAR(255)  NOT NULL,                -- the same path as in the menu ("/Arrangemang/Sommarserien/2026")
  PRIMARY KEY (EVENT_ID, SOURCE, ORDER_FIELD),
  CONSTRAINT FK_EVENTMAP_SECTIONS_EVENT FOREIGN KEY (EVENT_ID, SOURCE)
  REFERENCES EVENTMAP_EVENTS(EVENT_ID, SOURCE) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Images and PDF files on the page of an event. No foreign key to EVENTMAP_EVENTS, save.php and delete.php remove them.
CREATE TABLE IF NOT EXISTS EVENTMAP_FILES (
  EVENT_ID            VARCHAR(40)   NOT NULL,
  SOURCE              VARCHAR(10)   NOT NULL,
  FILE_ID             INT UNSIGNED  NOT NULL,
  ORDER_FIELD         INT           NOT NULL DEFAULT 0,
  CAPTION             VARCHAR(255)  NULL,
  PRIMARY KEY (EVENT_ID, SOURCE, FILE_ID),
  INDEX IDX_EVENTMAP_FILES_FILE (FILE_ID),
  CONSTRAINT FK_EVENTMAP_FILES_FILE FOREIGN KEY (FILE_ID)
  REFERENCES files(file_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
