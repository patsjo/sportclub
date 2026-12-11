<?php
//############################################################
//# File:    mapExport.php                                   #
//# Created: 2026-11-29                                      #
//# Author:  Patrik Sjokvist                                 #
//# -------------------------------------------------------- #
//# Buy the orienteering map (and the courses of a training  #
//# package) as a PDF, paid with Swish. See README "Buy      #
//# maps". JSON in (iType) and out, except DOWNLOAD and      #
//# COURSE_OVERVIEW that are GET (a link).                   #
//#  For everyone (no login):                                #
//#   CONFIG          frames (the ids of the club), papers,  #
//#                   the layouts of each frame, qualities,  #
//#                   scales, prices and the training        #
//#                   packages with courses                  #
//#   QUOTE           quality, items (each a map or a        #
//#                   course, frame, paper, scale, copies;   #
//#                   a relay course relay: maps, each team, #
//#                   leg and variant code, one print each): #
//#                   the pages, the price and how much of   #
//#                   each page has the map, an error per    #
//#                   item                                   #
//#   PREVIEW         as QUOTE, the pages as SVG             #
//#   ORDER           as QUOTE, a new order (an              #
//#                   administrator doesn't pay: ADMIN)      #
//#                   paymentMethod INVOICE, email, dueDays: #
//#                   paid with an invoice (logged in, at    #
//#                   most 50 a day to an address)           #
//#                   delivery PRINT, print (date, name,     #
//#                   phone, message): printed by the club,  #
//#                   the price per runner, the responsible  #
//#                   gets a mail and downloads the PDFs     #
//#   SEND_INVOICE    orderId, token, pdf (base64): the      #
//#                   invoice is mailed once                 #
//#   ORDER_STATUS    orderId, token                         #
//#   MY_ORDERS       stored (orderId, token of the maps in  #
//#                   the browser): the paid maps of the     #
//#                   person who is logged in, with any of   #
//#                   the logins of the person. The stored   #
//#                   maps without a person are saved to it. #
//#   SWISH_START     orderId, token                         #
//#   SWISH_STATUS    orderId, token, paymentId              #
//#   SWISH_CANCEL    orderId, token, paymentId              #
//#   RENDER          orderId, token, item, page (0-), makes #
//#                   one page, the last one makes the PDF.  #
//#                   With stream it answers at once and     #
//#                   tells how far it has come:             #
//#                     #progress {"step": "map" or "pdf",   #
//#                       "index", "total"} (the strips)     #
//#                     #result <bytes> and the JSON, or     #
//#                     #error and the error as JSON         #
//#   DOWNLOAD        GET orderId, token, item, the PDF      #
//#   COURSE_OVERVIEW GET courseId, the small course PNG     #
//#   EXAMPLE         GET layerId, zoom, the same piece of   #
//#                   the map in each zoom level (PNG)       #
//#   FRAME_EXAMPLE   GET frame, layerId, an A4 page of the  #
//#                   frame over the map (SVG)               #
//#   FRAME_OVERLAY   GET frame, paper, orientation, scale,  #
//#                   title, subtitle, page, pages: the      #
//#                   frame of a page without the map (SVG)  #
//#   AD_IMAGE        GET adId, the picture of an            #
//#                   advertisement (PNG or JPEG)            #
//#  For administrators:                                     #
//#   ADMIN           the packages (also hidden), prices     #
//#   SAVE_PRICES     prices (the map without a course)      #
//#   SAVE_PACKAGE    packageId (0 = new), title,            #
//#                   description, scale, circleMm, prices,  #
//#                   active, sortOrder, group (TRAINING or  #
//#                   OLD_EVENT, the heading in the shop)    #
//#   DELETE_PACKAGE  packageId (hidden when it is bought)   #
//#   SAVE_XML_COURSES packageId, courses (name, difficulty, #
//#                   length, climb, controls)               #
//#   SAVE_SVG_COURSES packageId, origin (mercator), courses #
//#                   (name, difficulty, length, climb,      #
//#                   parts: extent, svg, description,       #
//#                   points (the controls in order);        #
//#                   layouts; relay: a relay course, forks  #
//#                   and leg variations, see relay.ts;      #
//#                   courseId: replaces that OCAD course,   #
//#                   its pages stay), OCAD courses          #
//#   COURSE_SVG      courseId, the parts of an OCAD course  #
//#                   (origin, parts: extent, svg,           #
//#                   description) for placing the pages     #
//#   ADS             the advertisements of the library      #
//#   SAVE_AD         title, image (an SVG, PNG or JPEG      #
//#                   data url)                              #
//#   DELETE_AD       adId                                   #
//#   SAVE_COURSE_LAYOUTS courseId, layouts: how an OCAD     #
//#                   course is printed in each scale and    #
//#                   paper (orientation, pages, control     #
//#                   descriptions), whiteAreas (over the    #
//#                   map on all pages, Mercator)            #
//#   SAVE_LAYOUT_TEMPLATE packageId, template (courseIds,   #
//#                   layouts with the changes per course,   #
//#                   whiteAreas), courses ([{courseId,      #
//#                   layouts}] of each course of it): the   #
//#                   courses share the template             #
//#   LEAVE_LAYOUT_TEMPLATE courseId: no longer shared, the  #
//#                   layouts of the course stay             #
//#   SAVE_PNG_COURSE packageId, name, difficulty, left,     #
//#                   top, pixelSize, width, height,         #
//#                   overview (base64 PNG)                  #
//#   ADD_COURSE_IMAGE courseId, x, y, image (base64 PNG,    #
//#                   a piece of at most 1024 x 1024)        #
//#   COMPLETE_COURSE courseId, xmin, ymin, xmax, ymax       #
//#   UPDATE_COURSE   courseId, name, difficulty, sortOrder  #
//#   DELETE_COURSE   courseId                               #
//#   ORDERS          search (the payment id K123, the Swish #
//#                   id or reference), the latest orders    #
//#   SAVE_AREA       areaId (0 = new), layerId, name, year, #
//#                   polygon ([[lng, lat], ...]): an area   #
//#                   of the map and the year it is drawn    #
//#   DELETE_AREA     areaId                                 #
//#   SAVE_YEAR_SETTINGS clubName (the copyright), breakYear #
//#                   (null = one price), oldPrices (a page  #
//#                   with <25% drawn after the break year)  #
//#   INVOICE_ORDERS  the maps ordered with an invoice, and  #
//#                   the paid ones printed by the club      #
//#                   (printStatus)                          #
//#   INVOICE_LINK    orderId, shopUrl: paid, the buyer      #
//#                   gets the link to download the maps     #
//#   DELETE_INVOICE_ORDER orderId, an unpaid one            #
//#   SET_PRINT_STATUS orderId, printStatus (ORDERED, PAID,  #
//#                   PRINTED or DELIVERED), shopUrl: PAID   #
//#                   of an unpaid invoice is INVOICE_LINK   #
//#   PRINT_HISTORY   orderId, the changes of the status of  #
//#                   a printed map, by whom                 #
//#   SAVE_PRINT_SETTINGS print (price per runner, days      #
//#                   before, email of the responsible) of   #
//#                   the map without a course               #
//# The quote, the preview and the order take osm (true =    #
//# OpenStreetMap where the orienteering map isn't drawn).   #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-29  PatSjo  Initial version                      #
//# 2026-12-02  PatSjo  OpenStreetMap, the years of the maps #
//# 2026-12-06  PatSjo  Paid with an invoice                 #
//# 2026-12-06  PatSjo  Printed by the club                  #
//# 2026-12-06  PatSjo  Templates of the pages shared by      #
//#                     courses                              #
//############################################################

//############################################################
//# The configuration                                        #
//############################################################

// The layers that can be bought: the layerId (in mapExport.layerIds of the club config) => the tiles on the server
// ({z}/{x}/{y}, Google Mercator as the tiles of the web map). The best zoom level only needs to be on the server,
// with permissions 0600 nobody can download it. The first layer is the default.
$cMAP_EXPORT_LAYERS = array(
  'OrienteeringTileLayer' => '/home/okoriona/public_html/maptiles/orienteering/wgs84/{z}/{x}/{y}.png'
);
// The vector maps (made from the OCAD maps with the skill ocad_to_svg, svg_to_tiles.py) per layer: the tiles of the
// zoom level cMAP_EXPORT_VECTOR_ZOOM next to the PNG tiles, readable only by the server (0600). They are used instead
// of the PNG tiles from cMAP_EXPORT_VECTOR_MIN_ZOOM (the high quality, 18, and 17 for 1:15 000), the PNG tiles only
// where there is no vector map. A layer without them uses the PNG tiles.
$cMAP_EXPORT_VECTORS = array(
  'OrienteeringTileLayer' => '/home/okoriona/public_html/maptiles/orienteering/wgs84/svg/{z}/{x}/{y}.mxv'
);
$cMAP_EXPORT_VECTOR_ZOOM = 15;
$cMAP_EXPORT_VECTOR_MIN_ZOOM = 17;
// The zoom level of the normal and the high quality (a lower level is used when it is still more than
// cMAP_EXPORT_ENOUGH_DPI on the paper, e.g. 17 instead of 18 for 1:15 000)
$cMAP_EXPORT_ZOOM_BASE = 16;
$cMAP_EXPORT_ZOOM_GOOD = 18;
$cMAP_EXPORT_ENOUGH_DPI = 500;
// The lowest zoom level with the real map (not the overview), for the preview
$cMAP_EXPORT_ZOOM_PREVIEW = 14;
// A piece of the map in each zoom level (cMAP_EXPORT_ZOOM_PREVIEW to the best), always the same place, shown where
// the quality is chosen so the buyer can compare: per layer the middle (lng, lat) and the width and height in metres.
// A layer without it has no example.
$cMAP_EXPORT_EXAMPLES = array(
  'OrienteeringTileLayer' => array('lng' => 15.8553454, 'lat' => 56.1592318, 'meters' => 120)
);
// The scales the buyer can choose (a training package has its own scale first)
$cMAP_EXPORT_SCALES = array(15000, 10000, 7500, 5000, 4000, 3000);
$cMAP_EXPORT_DEFAULT_SCALE = 10000;
// At most this many pages across and down (3 x 3 = 9 pages)
$cMAP_EXPORT_MAX_COLS = 3;
$cMAP_EXPORT_MAX_ROWS = 3;
// How much the pages overlap on the paper
$cMAP_EXPORT_OVERLAP_MM = 10;
// The course (what isn't transparent) is at least this far from the edge of the map, otherwise more pages
$cMAP_EXPORT_COURSE_MARGIN_MM = 5;
// Where the map is (lng/lat: xmin, ymin, xmax, ymax), the middle of the pages must be inside, null = anywhere
$cMAP_EXPORT_EXTENT = array(15.39838, 56.0, 16.08225, 56.39629);
// The frame when the buyer hasn't chosen one, a file in include/mapExportFrames ("default" works for every club). The
// buyer chooses among the frames in mapExport.frames of the club config (the ids and the names).
$cMAP_EXPORT_FRAME = 'okorion';
// The frames the buyer may choose, null = all in include/mapExportFrames
$cMAP_EXPORT_FRAMES = array('okorion', 'karlskrona');
// The texts and the logo (PNG or JPEG) of the frame
$cMAP_EXPORT_TITLE = 'OK Orion';
$cMAP_EXPORT_COPYRIGHT = '© OK Orion. Kopiering utöver licensen är förbjuden.';
$cMAP_EXPORT_LOGO_FILE = $_SERVER["DOCUMENT_ROOT"] . '/images/okorion_logo.png';
// The PDF files are saved here (outside the web root, made when missing) and removed after the days. They are made
// again from the order when someone downloads after that.
$cMAP_EXPORT_CACHE_DIR = '/home/okoriona/mapExport';
$cMAP_EXPORT_CACHE_DAYS = 14;
// OpenStreetMap where the orienteering map isn't drawn, when the buyer chooses it ('' = the buyer can't). The tiles
// are saved in the cache directory (osm/) for the days (at least 7, the tile usage policy of tile.openstreetmap.org),
// the requests tell who they are from (the User-Agent, '' = "sportclub map export (the host)"). The zoom level of
// OpenStreetMap gives about cMAP_EXPORT_OSM_DPI on the paper (the text about as large as on a screen).
$cMAP_EXPORT_OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
$cMAP_EXPORT_OSM_USER_AGENT = '';
$cMAP_EXPORT_OSM_CACHE_DAYS = 30;
$cMAP_EXPORT_OSM_DPI = 200;
// The shop on the web site, the link in the mail to the responsible of the printed maps ('' = /shop on the site of
// GetInvoiceWebUrl in swishKeys.php)
$cMAP_EXPORT_SHOP_URL = '';

//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/db.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/functions.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/users.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/settings.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/invoices.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapExport.php");

// The error handler of functions.php stops at every warning, also the ones silenced with @ (e.g. a tile that can't
// be read) and the deprecated ones of a newer PHP (e.g. E_USER_ERROR in trigger_error in PHP 8.4). Only the
// reported levels stop here, and in stream mode the error is told in the answer that has begun.
$mxStreaming = false;
set_error_handler(function ($iErrno, $iErrstr, $iErrfile, $iErrline) {
  if (!(error_reporting() & $iErrno))
  {
    return true;
  }
  if ($GLOBALS['mxStreaming'])
  {
    global $db_conn;
    if (isset($db_conn))
    {
      @mysqli_rollback($db_conn);
    }
    mxStreamSend("#error\n" . json_encode(array('message' => $iErrstr, 'phpFile' => $iErrfile, 'phpLineNumber' => $iErrline)));
    exit(1);
  }
  return error_handler($iErrno, $iErrstr, $iErrfile, $iErrline);
});

cors();
// Logged in or not, an administrator gets more
setUserID();

header("Cache-Control: no-cache, must-revalidate"); // HTTP/1.1
header("Expires: Mon, 26 Jul 1997 05:00:00 GMT"); // Date in the past

$isGet = $_SERVER['REQUEST_METHOD'] == 'GET';
if ($isGet)
{
  $input = (object) $_GET;
}
else
{
  $json = file_get_contents('php://input');
  $input = json_decode($json === false ? '' : $json);
}
if (!is_object($input) || !isset($input->iType) || !is_string($input->iType))
{
  trigger_error('Felaktig parameter "iType".', E_USER_ERROR);
}
if ($isGet && !in_array($input->iType, array('DOWNLOAD', 'COURSE_OVERVIEW', 'EXAMPLE', 'FRAME_EXAMPLE', 'FRAME_OVERLAY', 'AD_IMAGE'), true))
{
  trigger_error('Felaktig parameter "iType".', E_USER_ERROR);
}

OpenDatabase();
$isAdmin = $user_id > 0 && ValidGroup($cADMIN_GROUP_ID);
$adminTypes = array('ADMIN', 'SAVE_PRICES', 'SAVE_PACKAGE', 'DELETE_PACKAGE', 'SAVE_XML_COURSES', 'SAVE_SVG_COURSES', 'SAVE_PNG_COURSE', 'ADD_COURSE_IMAGE',
                    'COURSE_SVG', 'SAVE_COURSE_LAYOUTS', 'SAVE_LAYOUT_TEMPLATE', 'LEAVE_LAYOUT_TEMPLATE', 'ADS', 'SAVE_AD', 'DELETE_AD', 'COMPLETE_COURSE', 'UPDATE_COURSE',
                    'DELETE_COURSE', 'ORDERS', 'SAVE_AREA', 'DELETE_AREA', 'SAVE_YEAR_SETTINGS', 'INVOICE_ORDERS', 'INVOICE_LINK', 'SET_PRINT_STATUS', 'PRINT_HISTORY',
                    'DELETE_INVOICE_ORDER', 'SAVE_PRINT_SETTINGS');
if (in_array($input->iType, $adminTypes, true) && !$isAdmin)
{
  NotAuthorized(true);
}

function mxInt($iInput, $iName, $iDefault = 0)
{
  return isset($iInput->$iName) && is_numeric($iInput->$iName) ? intval($iInput->$iName) : $iDefault;
}

function mxFloat($iInput, $iName, $iDefault = null)
{
  return isset($iInput->$iName) && is_numeric($iInput->$iName) ? floatval($iInput->$iName) : $iDefault;
}

function mxString($iInput, $iName, $iMaxLength)
{
  if (!isset($iInput->$iName) || !is_string($iInput->$iName))
  {
    return '';
  }
  preg_match_all('/./us', trim($iInput->$iName), $matches);
  return implode('', array_slice($matches[0], 0, $iMaxLength));
}

function mxSql($iValue)
{
  return "'" . \db\mysql_real_escape_string($iValue) . "'";
}

function mxDifficulty($iInput)
{
  global $cMAP_EXPORT_DIFFICULTIES;
  return isset($iInput->difficulty) && in_array($iInput->difficulty, $cMAP_EXPORT_DIFFICULTIES, true) ? $iInput->difficulty : null;
}

// The email address of the person who is logged in (the user, the Google/Facebook account or the guest), '' when it
// is unknown, the address the invoice is sent to from the start
function mxBuyerEmail()
{
  global $user_id, $oauth_id, $oauthGuest;
  $email = null;
  if ($user_id > 0)
  {
    $row = sqlFirstRow(sprintf("SELECT email FROM users WHERE user_id = %d", $user_id));
    $email = is_null($row) ? null : $row['email'];
  }
  if (is_null(mapExportValidEmail($email)) && $oauth_id > 0)
  {
    $row = sqlFirstRow(sprintf("SELECT email FROM user_oauth WHERE oauth_id = %d", $oauth_id));
    $email = is_null($row) ? null : $row['email'];
  }
  if (is_null(mapExportValidEmail($email)) && $user_id <= 0 && $oauth_id <= 0 && is_array($oauthGuest) && isset($oauthGuest['e']))
  {
    $email = $oauthGuest['e'];
  }
  $valid = mapExportValidEmail($email);
  return is_null($valid) ? '' : $valid;
}

// Somebody is logged in (a user, a Google/Facebook account or a guest), needed to pay with an invoice
function mxLoggedIn()
{
  global $user_id, $oauth_id, $oauthGuest;
  return $user_id > 0 || $oauth_id > 0 || !is_null($oauthGuest);
}

// The invoice orders for the administrator, and the maps printed by the club that are paid (or free), the unpaid
// invoices first, with the name of the buyer and the status of the printed maps
function mxInvoiceOrders()
{
  global $cMAP_EXPORT_ORDER_SELECT;
  $orders = array();
  $withOAuth = mapExportHasOAuthColumn();
  $result = sqlQueryOrError(str_replace("SELECT o.*,", "SELECT o.*, u.first_name AS BUYER_FIRST_NAME, u.last_name AS BUYER_LAST_NAME, " .
                                        ($withOAuth ? "a.name AS BUYER_OAUTH_NAME," : "NULL AS BUYER_OAUTH_NAME,"), $cMAP_EXPORT_ORDER_SELECT) .
                            "LEFT OUTER JOIN users u ON (u.user_id = o.USER_ID) " .
                            ($withOAuth ? "LEFT OUTER JOIN user_oauth a ON (a.oauth_id = o.OAUTH_ID) " : "") .
                            "WHERE (o.PAYMENT_METHOD = 'INVOICE'" . (mapExportHasPrintColumns() ? " OR (o.DELIVERY = 'PRINT' AND o.STATUS <> 'UNPAID')" : "") . ") " .
                            "ORDER BY CASE WHEN o.STATUS = 'UNPAID' THEN 0 ELSE 1 END, o.ORDER_ID DESC LIMIT 300");
  while ($row = \db\mysql_fetch_assoc($result))
  {
    $order = mapExportOrderFromRow($row);
    $order['items'] = array_map(function ($iItem) {
      return array('title' => $iItem['title'], 'pages' => $iItem['pages']);
    }, $order['parameters']['items']);
    unset($order['parameters']);
    $name = trim((string) $row['BUYER_FIRST_NAME'] . ' ' . (string) $row['BUYER_LAST_NAME']);
    $order['buyerName'] = $name != '' ? $name : (is_null($row['BUYER_OAUTH_NAME']) ? '' : $row['BUYER_OAUTH_NAME']);
    $order['printStatus'] = $order['delivery'] == 'PRINT' ? mapOrderPrintStatus($row) : null;
    $orders[] = $order;
  }
  \db\mysql_free_result($result);
  return $orders;
}

// An invoice order of the administrator
function mxLoadInvoiceOrder($iInput)
{
  if (!mapExportHasInvoiceColumns())
  {
    trigger_error('Kolumnerna för fakturor saknas, kör den sista delen av mysql/patches/sportclub_patch_2.8.sql.', E_USER_ERROR);
  }
  $order = mapExportLoadOrder(mxInt($iInput, 'orderId'), null);
  if (is_null($order) || $order['paymentMethod'] != 'INVOICE')
  {
    trigger_error('Fakturabeställningen finns inte.', E_USER_ERROR);
  }
  return $order;
}

// The administrator has seen the payment of an invoice order: it is paid (unless it is already, a printed map too) and
// the buyer gets the link to download the maps (the receipt of printed maps). Nothing is saved when the mail can't be
// sent.
function mxInvoicePaid($iOrder, $iInput)
{
  global $user_id;
  $shopUrl = isset($iInput->shopUrl) && is_string($iInput->shopUrl) && preg_match('#^https?://[^\s"<>]+$#', $iInput->shopUrl)
    ? $iInput->shopUrl : null;
  if (is_null($shopUrl))
  {
    trigger_error('Felaktig parameter "shopUrl".', E_USER_ERROR);
  }
  if ($iOrder['status'] != 'UNPAID' && !mapExportCanDownload($iOrder))
  {
    trigger_error('Köpet kan inte laddas ner.', E_USER_ERROR);
  }
  $link = $shopUrl . (strpos($shopUrl, '?') === false ? '?' : '&') . 'order=' . $iOrder['orderId'] . '&token=' . $iOrder['token'];
  $club = isset($GLOBALS['cMAP_EXPORT_TITLE']) ? $GLOBALS['cMAP_EXPORT_TITLE'] : '';
  // The printed maps are fetched, the buyer only gets the receipt
  $text = "Hej!\r\n\r\n" .
          "Vi har fått din betalning för " . $iOrder['title'] . " (" . $iOrder['orderCode'] . "), tack!\r\n\r\n" .
          ($iOrder['delivery'] == 'PRINT'
            ? "Kartorna skrivs ut av klubben till " . $iOrder['printDate'] . ".\r\n"
            : "Ladda ner kartan här:\r\n" . $link . "\r\n\r\n" .
              "Länken är din, dela den inte. Är du inloggad finns kartan också under Mina kartor.\r\n") .
          ($club != '' ? "\r\nMed vänliga hälsningar\r\n" . $club . "\r\n" : "");
  if (!mapExportSendMail($iOrder['invoiceEmail'], $iOrder['delivery'] == 'PRINT' ? 'Kvitto ' . $iOrder['orderCode'] . ' – ' . $iOrder['title']
                                                 : 'Din karta ' . $iOrder['orderCode'] . ' är klar att ladda ner', $text))
  {
    trigger_error('Mejlet kunde inte skickas till ' . $iOrder['invoiceEmail'] . '.', E_USER_ERROR);
  }
  if ($iOrder['status'] == 'UNPAID')
  {
    sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET STATUS = 'PAID', PAID_AMOUNT = AMOUNT, PAID_DATE = NOW() " .
                            "WHERE ORDER_ID = %d AND STATUS = 'UNPAID'", $iOrder['orderId']));
    setMapOrderPrintStatus($iOrder['orderId'], 'PAID', $user_id, 'ORDERED');
  }
  sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET LINK_SENT_DATE = NOW() WHERE ORDER_ID = %d", $iOrder['orderId']));
}

// The order of the buyer (orderId + token), or of an administrator without the token
function mxLoadOrder($iInput)
{
  global $isAdmin;
  $token = isset($iInput->token) && is_string($iInput->token) && $iInput->token != '' ? $iInput->token : null;
  $order = mapExportLoadOrder(mxInt($iInput, 'orderId'), is_null($token) && $isAdmin ? null : (is_null($token) ? '-' : $token));
  if (is_null($order))
  {
    trigger_error('Köpet finns inte.', E_USER_ERROR);
  }
  return $order;
}

// The Swish payment of the order
function mxLoadPayment($iOrder, $iPaymentId)
{
  if (!isSwishPaymentId($iPaymentId))
  {
    trigger_error('Felaktig parameter "paymentId".', E_USER_ERROR);
  }
  $payment = sqlFirstRow(sprintf("SELECT * FROM SWISH_PAYMENTS WHERE PAYMENT_ID = '%s' AND MAP_ORDER_ID = %d", $iPaymentId, $iOrder['orderId']));
  if (is_null($payment))
  {
    trigger_error('Betalningen finns inte.', E_USER_ERROR);
  }
  return $payment;
}

function mxPaymentStatus($iPaymentId)
{
  $payment = sqlFirstRow(sprintf("SELECT s.STATUS, s.AMOUNT, s.ERROR_CODE, s.ERROR_MESSAGE, o.STATUS AS ORDER_STATUS " .
                                 "FROM SWISH_PAYMENTS s INNER JOIN MAP_ORDERS o ON (s.MAP_ORDER_ID = o.ORDER_ID) WHERE s.PAYMENT_ID = '%s'", $iPaymentId));
  $x = new stdClass();
  $x->paymentId = $iPaymentId;
  $x->status = $payment['STATUS'];
  $x->amount = invoiceMoney($payment['AMOUNT']);
  $x->errorCode = $payment['ERROR_CODE'];
  $x->errorMessage = $payment['ERROR_MESSAGE'];
  $x->orderStatus = $payment['ORDER_STATUS'];
  return $x;
}

// A course of the package
function mxLoadCourse($iCourseId)
{
  $course = mapExportLoadCourse($iCourseId);
  if (is_null($course))
  {
    trigger_error('Banan finns inte.', E_USER_ERROR);
  }
  return $course;
}

function mxStreamSend($iText)
{
  echo $iText;
  @flush();
}

// The answer begins at once (no buffers, no compression), so the browser sees how far the work has come and the web
// host doesn't close a long request
function mxStreamStart()
{
  $GLOBALS['mxStreaming'] = true;
  while (ob_get_level() > 0)
  {
    ob_end_clean();
  }
  @ini_set('zlib.output_compression', '0');
  @ini_set('implicit_flush', '1');
  if (function_exists('apache_setenv'))
  {
    @apache_setenv('no-gzip', '1');
  }
  header('Content-type: text/plain; charset=utf-8');
  header('Cache-Control: no-cache, no-store, no-transform');
  header('X-Accel-Buffering: no');
  // Buffers along the way often wait for a few kB
  mxStreamSend('#start ' . str_repeat(' ', 4096) . "\n");
  // At most twice a second, and always the last
  $GLOBALS['cMAP_EXPORT_PROGRESS'] = function ($iStep, $iIndex, $iTotal) {
    static $lastSent = 0;
    if ($iIndex < $iTotal && microtime(true) - $lastSent < 0.5)
    {
      return;
    }
    $lastSent = microtime(true);
    mxStreamSend('#progress ' . json_encode(array('step' => $iStep, 'index' => $iIndex, 'total' => $iTotal)) . "\n");
  };
}

// A guest (Google/Facebook, not saved) is saved now, so the map can be the guest's on every device
function mxSaveGuest()
{
  global $user_id, $oauth_id, $oauthGuest;
  if ($user_id <= 0 && $oauth_id <= 0 && !is_null($oauthGuest))
  {
    ensureOAuthAccount();
  }
}

function mxDownloadName($iItemOrder)
{
  $p = $iItemOrder['parameters'];
  $title = isset($GLOBALS['cMAP_EXPORT_TITLE']) ? $GLOBALS['cMAP_EXPORT_TITLE'] : 'Karta';
  $name = $title . '_' . mapExportOrderCode($iItemOrder['orderId']) . '_' . ($iItemOrder['itemIndex'] + 1) . '_' . $p['paper'] . '_' . $p['scale'];
  $name = preg_replace('/[^A-Za-z0-9_-]+/', '_', strtr($name, array('å' => 'a', 'ä' => 'a', 'ö' => 'o', 'Å' => 'A', 'Ä' => 'A', 'Ö' => 'O')));
  return trim($name, '_') . '.pdf';
}

// What the buyer sees of each checked item (the quote)
function mxQuoteItems($iOrder)
{
  $items = array();
  foreach ($iOrder['items'] as $item)
  {
    $x = new stdClass();
    $x->error = isset($item['error']) ? $item['error'] : null;
    if (isset($item['parameters']))
    {
      $p = $item['parameters'];
      $x->title = isset($p['title']) ? $p['title'] : '';
      $x->orientation = $p['orientation'];
      $x->cols = $p['cols'];
      $x->rows = $p['rows'];
      $x->lng = $p['lng'];
      $x->lat = $p['lat'];
      $x->zoom = $p['zoom'];
      $x->pages = $item['pages'];
      $x->amount = $item['amount'];
      $x->coverage = $item['coverage'];
      // Each page: the years its maps are drawn, an older map (the price up to the break year), how much (%) is drawn
      // after the break year and its price
      $x->pageYears = $p['pageYears'];
      $x->pageOld = $p['pageOld'];
      $x->pageNewer = isset($p['pageNewer']) ? $p['pageNewer'] : null;
      $x->pageAmounts = $p['pageAmounts'];
    }
    $items[] = $x;
  }
  return $items;
}

$rows = new stdClass();

switch ($input->iType)
{
  case 'CONFIG':
    $rows->swishEnabled = swishEnabled();
    // The map can be paid with an invoice by someone who is logged in, to their address from the start
    $rows->invoiceEnabled = mapExportInvoiceEnabled();
    $rows->loggedIn = mxLoggedIn();
    $rows->buyerEmail = $rows->invoiceEnabled && $rows->loggedIn ? mxBuyerEmail() : '';
    $rows->isAdmin = $isAdmin;
    $rows->maxCols = intval($cMAP_EXPORT_MAX_COLS);
    $rows->maxRows = intval($cMAP_EXPORT_MAX_ROWS);
    $rows->overlapMm = floatval($cMAP_EXPORT_OVERLAP_MM);
    $rows->maxCopies = $cMAP_EXPORT_MAX_COPIES;
    $rows->scales = $cMAP_EXPORT_SCALES;
    $rows->defaultScale = $cMAP_EXPORT_DEFAULT_SCALE;
    $rows->extent = is_array($cMAP_EXPORT_EXTENT) ? array('xmin' => $cMAP_EXPORT_EXTENT[0], 'ymin' => $cMAP_EXPORT_EXTENT[1],
                                                         'xmax' => $cMAP_EXPORT_EXTENT[2], 'ymax' => $cMAP_EXPORT_EXTENT[3]) : null;
    $rows->layerIds = array_keys(mapExportLayers());
    $zoomLevels = mapExportZoomLevels();
    $rows->qualities = array();
    foreach ($cMAP_EXPORT_QUALITIES as $quality)
    {
      $x = new stdClass();
      $x->quality = $quality;
      $x->zoom = $zoomLevels[$quality];
      $rows->qualities[] = $x;
    }
    // The frames of the club (the ids in its config) that the server has, else the frame of the server
    $rows->frames = array();
    if (isset($input->frames) && is_array($input->frames))
    {
      foreach ($input->frames as $frameId)
      {
        if (mapExportFrameExists($frameId) && !in_array($frameId, $rows->frames, true))
        {
          $rows->frames[] = $frameId;
        }
      }
    }
    if (count($rows->frames) == 0)
    {
      $rows->frames[] = mapExportFrameId(null);
    }
    // The page and the map on it for each frame and paper, the web draws the pages in the map from it
    $rows->layouts = array();
    foreach ($rows->frames as $frameId)
    {
      foreach ($cMAP_EXPORT_PAPERS as $paper)
      {
        foreach ($cMAP_EXPORT_ORIENTATIONS as $orientation)
        {
          $layout = mapExportFrameLayout($paper, $orientation, $frameId);
          // reserved: what the legend of the tracks must not cover (the copyright and what the frame draws on the map)
          $rows->layouts[] = array('frame' => $frameId, 'paper' => $paper, 'orientation' => $orientation, 'pageWidth' => $layout['pageWidth'],
                                   'pageHeight' => $layout['pageHeight'], 'mapX' => $layout['mapX'], 'mapY' => $layout['mapY'],
                                   'mapWidth' => $layout['mapWidth'], 'mapHeight' => $layout['mapHeight'],
                                   'reserved' => mapExportDescriptionReserved($layout));
        }
      }
    }
    $rows->prices = mapExportMapPrices();
    // The prices of the older maps (null = one price), and the years the maps of each layer are drawn
    $rows->oldPrices = mapExportOldPrices();
    $rows->osm = mapExportOsmEnabled();
    $rows->mapYears = array();
    foreach (mapExportLayers() as $layerId => $tiles)
    {
      $years = mapExportLayerYears($layerId);
      if (!is_null($years))
      {
        // With a break year: how much of the area (%) is drawn after it
        $rows->mapYears[] = array('layerId' => $layerId, 'from' => $years[0], 'to' => $years[1],
                                  'newerPercent' => is_null($rows->oldPrices) ? null
                                    : mapExportNewerPercent($layerId, $rows->oldPrices['breakYear']));
      }
    }
    // Printed by the club: the price per runner and the days before (not the responsible), null = not printed
    $rows->print = mapExportPublicPrint(mapExportGeneralPrint());
    $rows->packages = mapExportLoadPackages(false);
    foreach ($rows->packages as $index => $package)
    {
      $years = mapExportPackageYears($package);
      $rows->packages[$index]['years'] = is_null($years) ? null : array('from' => $years[0], 'to' => $years[1]);
      $rows->packages[$index]['print'] = mapExportPublicPrint($package['print']);
    }
    // The layers with an example of the zoom levels (EXAMPLE), and its size
    $rows->examples = array();
    foreach (mapExportLayers() as $layerId => $tiles)
    {
      $example = mapExportExample($layerId);
      if (!is_null($example))
      {
        $rows->examples[] = array('layerId' => $layerId, 'meters' => $example['meters'], 'minZoom' => $example['minZoom'],
                                  'maxZoom' => $example['maxZoom']);
      }
    }
    // Where the vector maps are and how large their tiles are, the web estimates the size of a page from it
    $rows->vectors = array();
    foreach (mapExportLayers() as $layerId => $tiles)
    {
      $files = mapExportVectorIndex($layerId);
      if (!is_null($files))
      {
        $rows->vectors[] = array('layerId' => $layerId, 'zoom' => mapExportVectorZoom(),
                                 'minZoom' => intval(mapExportSetting('cMAP_EXPORT_VECTOR_MIN_ZOOM', 17)), 'tiles' => $files);
      }
    }
    // In the address of the examples, a new one when they are changed (the browser keeps them for a day)
    $rows->exampleVersion = mapExportExampleVersion($rows->frames);
    // The running and ski tracks that can be bought on the map (none when the club has no MAP_TRACKS)
    $rows->tracks = mapExportPublicTracks();
    break;

  case 'FRAME_EXAMPLE':
    $file = mapExportFrameExampleFile(isset($input->frame) && is_string($input->frame) ? $input->frame : '',
                                      isset($input->layerId) && is_string($input->layerId) ? $input->layerId : null);
    CloseDatabase();
    while (ob_get_level() > 0)
    {
      ob_end_clean();
    }
    if (is_null($file))
    {
      http_response_code(404);
      exit(0);
    }
    header('Content-Type: image/svg+xml');
    header('Content-Length: ' . filesize($file));
    header('Cache-Control: public, max-age=86400');
    header('Expires: ' . gmdate('D, d M Y H:i:s', time() + 86400) . ' GMT');
    readfile($file);
    exit(0);

  case 'FRAME_OVERLAY':
    $svg = mapExportFrameOverlaySvg(isset($input->frame) && is_string($input->frame) ? $input->frame : '',
                                    isset($input->paper) && is_string($input->paper) ? $input->paper : '',
                                    isset($input->orientation) && is_string($input->orientation) ? $input->orientation : '',
                                    mxInt($input, 'scale', 10000), mxString($input, 'title', 100), mxString($input, 'subtitle', 100),
                                    mxInt($input, 'page'), mxInt($input, 'pages', 1));
    CloseDatabase();
    while (ob_get_level() > 0)
    {
      ob_end_clean();
    }
    if (is_null($svg))
    {
      http_response_code(404);
      exit(0);
    }
    header('Content-Type: image/svg+xml');
    header('Content-Length: ' . strlen($svg));
    header('Cache-Control: public, max-age=600');
    echo $svg;
    exit(0);

  case 'AD_IMAGE':
    // The picture of an advertisement (it is printed on the maps, anyone may see it)
    $row = mapExportHasAdsTable() ? sqlFirstRow(sprintf("SELECT MIME, IMAGE FROM MAP_ADS WHERE AD_ID = %d", mxInt($input, 'adId'))) : null;
    CloseDatabase();
    while (ob_get_level() > 0)
    {
      ob_end_clean();
    }
    if (is_null($row))
    {
      http_response_code(404);
      exit(0);
    }
    header('Content-Type: ' . $row['MIME']);
    header('Content-Length: ' . strlen($row['IMAGE']));
    header('Cache-Control: public, max-age=86400');
    // An SVG opened by itself runs nothing (it is checked when saved, this is in case)
    header('X-Content-Type-Options: nosniff');
    header("Content-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox");
    echo $row['IMAGE'];
    exit(0);

  case 'EXAMPLE':
    $file = mapExportExampleFile(isset($input->layerId) && is_string($input->layerId) ? $input->layerId : '', mxInt($input, 'zoom'));
    CloseDatabase();
    while (ob_get_level() > 0)
    {
      ob_end_clean();
    }
    if (is_null($file))
    {
      http_response_code(404);
      exit(0);
    }
    // The same while the place is the same (it is in the name of the file)
    header('Content-Type: image/png');
    header('Content-Length: ' . filesize($file));
    header('Cache-Control: public, max-age=86400');
    header('Expires: ' . gmdate('D, d M Y H:i:s', time() + 86400) . ' GMT');
    readfile($file);
    exit(0);

  case 'QUOTE':
    $quote = mapExportQuote($input);
    $rows->amount = $quote['amount'];
    $rows->items = mxQuoteItems($quote);
    break;

  case 'PREVIEW':
    $valid = mapExportValidOrder($input);
    // Making the preview can take some seconds with many pages
    @set_time_limit(180);
    $rows->amount = $valid['amount'];
    $preview = mapExportPreview($valid);
    $rows->items = $preview['items'];
    $rows->warnings = $preview['warnings'];
    $rows->title = mapExportOrderTitle($valid);
    break;

  case 'ORDER':
    $valid = mapExportValidOrder($input);
    // Paid with an invoice: somebody logged in, the invoice is mailed to the address (SEND_INVOICE), at most
    // MAP_EXPORT_INVOICES_PER_DAY to an address. A free map, or an administrator who takes it without paying, is not paid.
    // An administrator gets the map without paying (asAdmin, also when an older web doesn't send it), or pays as anyone
    $asAdmin = $isAdmin && !(isset($input->asAdmin) && $input->asAdmin === false);
    $byInvoice = isset($input->paymentMethod) && $input->paymentMethod === 'INVOICE' && $valid['amount'] > 0 && !$asAdmin;
    $invoiceEmail = null;
    $dueDays = 30;
    if ($byInvoice)
    {
      if (!mapExportInvoiceEnabled())
      {
        trigger_error('Betalning med faktura är inte påslaget.', E_USER_ERROR);
      }
      if (!mxLoggedIn())
      {
        trigger_error('Logga in för att betala med faktura.', E_USER_ERROR);
      }
      $invoiceEmail = mapExportValidEmail(isset($input->email) ? $input->email : null);
      if (is_null($invoiceEmail))
      {
        trigger_error('Ange en giltig e-postadress för fakturan.', E_USER_ERROR);
      }
      $sent = sqlFirstRow(sprintf("SELECT COUNT(*) AS NUMBER_OF FROM MAP_ORDERS WHERE INVOICE_EMAIL = %s " .
                                  "AND CRE_DATE > DATE_SUB(NOW(), INTERVAL 1 DAY)", mxSql($invoiceEmail)));
      if (intval($sent['NUMBER_OF']) >= MAP_EXPORT_INVOICES_PER_DAY)
      {
        trigger_error('Högst ' . MAP_EXPORT_INVOICES_PER_DAY . ' fakturor per e-postadress och dygn, försök igen i morgon.', E_USER_ERROR);
      }
      // The days to the due date of the club (its invoice settings), 1-90
      $dueDays = max(1, min(90, mxInt($input, 'dueDays', 30)));
    }
    // Printed: the date of the training (at least the days before) and who fetches the maps
    $printInfo = $valid['delivery'] == 'PRINT' ? mapExportValidPrintInfo($input, $valid['printDays']) : null;
    // Orders that were never paid are removed after a week, not the invoices (the administrator removes them)
    sqlQueryOrError("DELETE FROM MAP_ORDERS WHERE STATUS = 'UNPAID' AND CRE_DATE < DATE_SUB(NOW(), INTERVAL 7 DAY) " .
                    (mapExportHasInvoiceColumns() ? "AND PAYMENT_METHOD <> 'INVOICE' " : "") .
                    "AND NOT EXISTS (SELECT 1 FROM SWISH_PAYMENTS s WHERE s.MAP_ORDER_ID = MAP_ORDERS.ORDER_ID)");
    $token = bin2hex(random_bytes(16));
    // An administrator doesn't pay, the price is saved but nothing is paid
    $status = $valid['amount'] <= 0 ? 'FREE' : ($asAdmin ? 'ADMIN' : 'UNPAID');
    // The map is the person's who is logged in (the user, and the Google/Facebook account), on every device
    mxSaveGuest();
    $withOAuth = mapExportHasOAuthColumn();
    sqlQueryOrError(sprintf("INSERT INTO MAP_ORDERS (ORDER_TOKEN, PACKAGE_ID, COURSE_ID, TITLE, PARAMETERS, PAGES, COPIES, AMOUNT, STATUS, " .
                            "PAID_AMOUNT, PAID_DATE, USER_ID, " . ($withOAuth ? "OAUTH_ID, " : "") . "DOWNLOADS, CRE_DATE) " .
                            "VALUES ('%s', %s, %s, %s, %s, %d, %d, %s, '%s', 0, %s, %s, " . ($withOAuth ? ($oauth_id > 0 ? intval($oauth_id) : 'NULL') . ", " : "") .
                            "0, NOW())",
                            $token,
                            is_null($valid['items'][0]['parameters']['packageId']) ? 'NULL' : $valid['items'][0]['parameters']['packageId'],
                            count($valid['items']) == 1 && !is_null($valid['items'][0]['parameters']['courseId'])
                              ? $valid['items'][0]['parameters']['courseId'] : 'NULL',
                            mxSql(mapExportOrderTitle($valid)),
                            mxSql(json_encode(mapExportOrderParameters($valid))),
                            $valid['pages'],
                            $valid['copies'],
                            number_format($valid['amount'], 2, '.', ''),
                            $status,
                            $status == 'UNPAID' ? 'NULL' : 'NOW()',
                            $user_id > 0 ? intval($user_id) : 'NULL'));
    $orderId = \db\mysql_insert_id();
    if ($byInvoice)
    {
      sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET PAYMENT_METHOD = 'INVOICE', INVOICE_EMAIL = %s, " .
                              "INVOICE_DUE_DATE = DATE_ADD(CURDATE(), INTERVAL %d DAY) WHERE ORDER_ID = %d",
                              mxSql($invoiceEmail), $dueDays, $orderId));
    }
    if ($valid['delivery'] == 'PRINT')
    {
      // Printed by the club: the responsible gets the order (the mail is made now, sent when it is paid, the invoice
      // is sent, or now when nothing is paid) and downloads the PDFs with a token of their own
      $printToken = bin2hex(random_bytes(16));
      $buyerEmail = !is_null($invoiceEmail) ? $invoiceEmail : (mxLoggedIn() ? mxBuyerEmail() : '');
      sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET DELIVERY = 'PRINT', PRINT_DATE = '%s', PRINT_NAME = %s, PRINT_PHONE = %s, " .
                              "PRINT_MESSAGE = %s, PRINT_EMAIL = %s, PRINT_TOKEN = '%s', PRINT_MAIL_TEXT = %s WHERE ORDER_ID = %d",
                              $printInfo['date'], mxSql($printInfo['name']), mxSql($printInfo['phone']), mxSql($printInfo['message']),
                              mxSql($valid['printEmail']), $printToken,
                              mxSql(mapExportPrintMailText($orderId, $printToken, $valid, $printInfo, $buyerEmail)), $orderId));
      if ($status == 'FREE' || $status == 'ADMIN')
      {
        sendMapOrderPrintMail($orderId, $status == 'FREE' ? 'Gratis, ingen betalning.' : 'Beställd av en administratör, ingen betalning.');
      }
      // Its first status, by the buyer (nothing to pay: paid)
      setMapOrderPrintStatus($orderId, $status == 'UNPAID' ? 'ORDERED' : 'PAID', $user_id, null, true);
    }
    $rows = mapExportOrderStatus(mapExportLoadOrder($orderId, $token));
    break;

  case 'SEND_INVOICE':
    // The invoice the browser made (a PDF with the preview of the maps) is mailed once to the address of the order
    $order = mxLoadOrder($input);
    if ($order['paymentMethod'] != 'INVOICE' || $order['status'] != 'UNPAID')
    {
      trigger_error('Köpet betalas inte med faktura.', E_USER_ERROR);
    }
    if (!is_null($order['invoiceSentDate']))
    {
      trigger_error('Fakturan är redan skickad.', E_USER_ERROR);
    }
    $pdf = isset($input->pdf) && is_string($input->pdf) ? base64_decode($input->pdf, true) : false;
    if ($pdf === false || strlen($pdf) > 20 * 1024 * 1024 || substr($pdf, 0, 5) != '%PDF-')
    {
      trigger_error('Fakturan kunde inte läsas.', E_USER_ERROR);
    }
    $club = isset($GLOBALS['cMAP_EXPORT_TITLE']) ? $GLOBALS['cMAP_EXPORT_TITLE'] : '';
    $text = "Hej!\r\n\r\n" .
            "Tack för din beställning av " . $order['title'] . " (" . $order['orderCode'] . ")" . ($club != '' ? " från " . $club : "") . ".\r\n\r\n" .
            "Fakturan är bifogad, med en förhandsvisning av kartan. Betala " . mapExportMoneyText($order['amount']) . " kr senast " .
            $order['invoiceDueDate'] . " och ange " . $order['orderCode'] . " som meddelande. Betalningsuppgifterna finns i fakturan.\r\n\r\n" .
            ($order['delivery'] == 'PRINT'
              ? "Kartorna skrivs ut av klubben till " . $order['printDate'] . ".\r\n"
              : "När vi har sett din betalning får du ett mejl med en länk där du laddar ner kartan.\r\n") .
            ($club != '' ? "\r\nMed vänliga hälsningar\r\n" . $club . "\r\n" : "");
    if (!mapExportSendMail($order['invoiceEmail'], 'Faktura ' . $order['orderCode'] . ' – ' . $order['title'], $text,
                           'Faktura_' . $order['orderCode'] . '.pdf', $pdf))
    {
      trigger_error('Fakturan kunde inte skickas till ' . $order['invoiceEmail'] . '.', E_USER_ERROR);
    }
    sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET INVOICE_SENT_DATE = NOW() WHERE ORDER_ID = %d", $order['orderId']));
    // Printed by the club: the responsible gets the order now (it is printed before the invoice is paid)
    sendMapOrderPrintMail($order['orderId'], 'Betalas mot faktura ' . $order['orderCode'] . ' till ' . $order['invoiceEmail'] .
                                             ', förfaller ' . $order['invoiceDueDate'] . ' (inte betald än).');
    $rows = mapExportOrderStatus(mxLoadOrder($input));
    break;

  case 'INVOICE_ORDERS':
    if (!mapExportHasInvoiceColumns())
    {
      trigger_error('Kolumnerna för fakturor saknas, kör den sista delen av mysql/patches/sportclub_patch_2.8.sql.', E_USER_ERROR);
    }
    $rows->orders = mxInvoiceOrders();
    // The status of the printed maps can be changed (the last part of sportclub_patch_2.8.sql)
    $rows->printStatus = mapOrderHasPrintStatus();
    break;

  case 'INVOICE_LINK':
    // The administrator has seen the payment: the order is paid (unless it is already) and the buyer gets the link
    // to download the maps. Nothing is saved when the mail can't be sent.
    mxInvoicePaid(mxLoadInvoiceOrder($input), $input);
    $rows->orders = mxInvoiceOrders();
    break;

  case 'SET_PRINT_STATUS':
    // The status of a map printed by the club, by the administrator (saved with by whom). Paid of an unpaid invoice
    // is the same as INVOICE_LINK: it is paid and the buyer gets the receipt.
    if (!mapOrderHasPrintStatus())
    {
      trigger_error('Utskriftsstatusen saknas i databasen, kör den sista delen av mysql/patches/sportclub_patch_2.8.sql.', E_USER_ERROR);
    }
    $printStatus = isset($input->printStatus) && is_string($input->printStatus) ? $input->printStatus : '';
    if (!in_array($printStatus, mapOrderPrintStatuses(), true))
    {
      trigger_error('Felaktig parameter "printStatus".', E_USER_ERROR);
    }
    $order = mapExportLoadOrder(mxInt($input, 'orderId'), null);
    if (is_null($order) || $order['delivery'] != 'PRINT')
    {
      trigger_error('Utskriftsbeställningen finns inte.', E_USER_ERROR);
    }
    if ($printStatus == 'PAID' && $order['paymentMethod'] == 'INVOICE' && $order['status'] == 'UNPAID')
    {
      mxInvoicePaid($order, $input);
    }
    setMapOrderPrintStatus($order['orderId'], $printStatus, $user_id);
    $rows->orders = mxInvoiceOrders();
    $rows->printStatus = true;
    break;

  case 'PRINT_HISTORY':
    // Every change of the status of a printed map, the oldest first, by whom (the name of the user)
    $rows->history = array();
    if (mapOrderHasPrintStatus())
    {
      $result = sqlQueryOrError(sprintf("SELECT h.OLD_STATUS, h.NEW_STATUS, h.CHANGED_BY_USER_ID, h.CRE_DATE, u.first_name, u.last_name " .
                                        "FROM MAP_ORDER_HISTORY h LEFT OUTER JOIN users u ON (u.user_id = h.CHANGED_BY_USER_ID) " .
                                        "WHERE h.ORDER_ID = %d ORDER BY h.HISTORY_ID", mxInt($input, 'orderId')));
      while ($row = \db\mysql_fetch_assoc($result))
      {
        $name = trim((string) $row['first_name'] . ' ' . (string) $row['last_name']);
        $rows->history[] = array('oldStatus' => $row['OLD_STATUS'], 'newStatus' => $row['NEW_STATUS'],
                                 'changedBy' => is_null($row['CHANGED_BY_USER_ID']) ? null : ($name != '' ? $name : '#' . $row['CHANGED_BY_USER_ID']),
                                 'date' => $row['CRE_DATE']);
      }
      \db\mysql_free_result($result);
    }
    break;

  case 'DELETE_INVOICE_ORDER':
    // An order made by mistake, only when it isn't paid
    $order = mxLoadInvoiceOrder($input);
    if ($order['status'] != 'UNPAID')
    {
      trigger_error('Bara obetalda beställningar kan tas bort.', E_USER_ERROR);
    }
    sqlQueryOrError(sprintf("DELETE FROM SWISH_PAYMENTS WHERE MAP_ORDER_ID = %d AND STATUS <> 'PAID'", $order['orderId']));
    sqlQueryOrError(sprintf("DELETE FROM MAP_ORDERS WHERE ORDER_ID = %d AND STATUS = 'UNPAID'", $order['orderId']));
    $rows->orders = mxInvoiceOrders();
    break;

  case 'MY_ORDERS':
    $rows->orders = array();
    if ($user_id <= 0 && $oauth_id <= 0 && is_null($oauthGuest))
    {
      break;
    }
    // The paid maps of this browser that nobody has yet are the person's (the token shows they were bought here)
    $stored = isset($input->stored) && is_array($input->stored) ? array_slice($input->stored, 0, 200) : array();
    if (count($stored) > 0)
    {
      mxSaveGuest();
      $withOAuth = mapExportHasOAuthColumn();
      foreach ($stored as $item)
      {
        $orderId = is_object($item) && isset($item->orderId) && is_numeric($item->orderId) ? intval($item->orderId) : 0;
        $orderToken = is_object($item) && isset($item->token) && is_string($item->token) ? $item->token : '';
        if ($orderId <= 0 || preg_match('/^[0-9a-f]{32}$/', $orderToken) !== 1 || ($user_id <= 0 && (!$withOAuth || $oauth_id <= 0)))
        {
          continue;
        }
        sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET USER_ID = %s%s WHERE ORDER_ID = %d AND ORDER_TOKEN = '%s' AND USER_ID IS NULL%s " .
                                "AND STATUS IN ('PAID', 'FREE', 'ADMIN')",
                                $user_id > 0 ? intval($user_id) : 'NULL',
                                $withOAuth ? ', OAUTH_ID = ' . ($oauth_id > 0 ? intval($oauth_id) : 'NULL') : '',
                                $orderId, $orderToken, $withOAuth ? ' AND OAUTH_ID IS NULL' : ''));
      }
      CommitDatabase();
    }
    $result = sqlQueryOrError("SELECT o.ORDER_ID, o.ORDER_TOKEN, o.TITLE, o.PAGES, o.STATUS, o.CRE_DATE FROM MAP_ORDERS o " .
                              "WHERE o.STATUS IN ('PAID', 'FREE', 'ADMIN') AND " . mapExportMyOrdersWhere($user_id, $oauth_id) .
                              // The printed maps aren't downloaded by the buyer
                              (mapExportHasPrintColumns() ? " AND o.DELIVERY = 'PDF'" : "") .
                              " ORDER BY o.CRE_DATE DESC, o.ORDER_ID DESC LIMIT 500");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $rows->orders[] = array('orderId' => intval($row['ORDER_ID']), 'orderCode' => mapExportOrderCode($row['ORDER_ID']),
                              'token' => $row['ORDER_TOKEN'], 'title' => $row['TITLE'], 'pages' => intval($row['PAGES']),
                              'status' => $row['STATUS'], 'creDate' => $row['CRE_DATE']);
    }
    break;

  case 'ORDER_STATUS':
    $order = mxLoadOrder($input);
    // A payment that Swish hasn't called back about yet
    if ($order['status'] == 'UNPAID' && swishEnabled())
    {
      $result = sqlQueryOrError(sprintf("SELECT PAYMENT_ID FROM SWISH_PAYMENTS WHERE MAP_ORDER_ID = %d AND STATUS = 'CREATED'", $order['orderId']));
      $paymentIds = array();
      while ($row = \db\mysql_fetch_assoc($result))
      {
        $paymentIds[] = $row['PAYMENT_ID'];
      }
      \db\mysql_free_result($result);
      foreach ($paymentIds as $paymentId)
      {
        refreshSwishPayment($paymentId);
      }
      $order = mxLoadOrder($input);
    }
    $rows = mapExportOrderStatus($order);
    break;

  case 'SWISH_START':
    if (!swishEnabled())
    {
      trigger_error('Betalning med Swish är inte påslaget.', E_USER_ERROR);
    }
    $order = mxLoadOrder($input);
    if ($order['status'] != 'UNPAID')
    {
      trigger_error('Kartan är redan betald.', E_USER_ERROR);
    }
    // Only one payment at a time, an earlier unfinished payment is cancelled
    $result = sqlQueryOrError(sprintf("SELECT PAYMENT_ID FROM SWISH_PAYMENTS WHERE MAP_ORDER_ID = %d AND STATUS = 'CREATED'", $order['orderId']));
    $oldPaymentIds = array();
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $oldPaymentIds[] = $row['PAYMENT_ID'];
    }
    \db\mysql_free_result($result);
    foreach ($oldPaymentIds as $oldPaymentId)
    {
      if (refreshSwishPayment($oldPaymentId) == 'CREATED')
      {
        swishCancelPaymentRequest($oldPaymentId);
        refreshSwishPayment($oldPaymentId);
      }
    }
    if (sqlFirstRow(sprintf("SELECT STATUS FROM MAP_ORDERS WHERE ORDER_ID = %d", $order['orderId']))['STATUS'] != 'UNPAID')
    {
      CommitDatabase();
      trigger_error('Kartan är redan betald.', E_USER_ERROR);
    }
    // Saved before Swish is asked, so the callback finds the payment
    $paymentId = swishNewPaymentId();
    sqlQueryOrError(sprintf("INSERT INTO SWISH_PAYMENTS (PAYMENT_ID, INVOICE_ID, MAP_ORDER_ID, USER_ID, AMOUNT, STATUS, CRE_DATE, UPDATE_DATE) " .
                            "VALUES ('%s', NULL, %d, %s, %s, 'CREATED', NOW(), NOW())",
                            $paymentId, $order['orderId'], $user_id > 0 ? intval($user_id) : 'NULL', number_format($order['amount'], 2, '.', '')));
    CommitDatabase();
    $response = swishCreatePaymentRequest($paymentId, $order['orderId'], $order['amount'],
                                          'Karta ' . mapExportOrderCode($order['orderId']), mapExportOrderCode($order['orderId']));
    if ($response->status != 201)
    {
      sqlQueryOrError(sprintf("DELETE FROM SWISH_PAYMENTS WHERE PAYMENT_ID = '%s'", $paymentId));
      CommitDatabase();
      trigger_error(swishErrorText($response), E_USER_ERROR);
    }
    $rows->paymentId = $paymentId;
    $rows->amount = $order['amount'];
    $rows->token = isset($response->headers['paymentrequesttoken']) ? $response->headers['paymentrequesttoken'] : null;
    $rows->qrCode = is_null($rows->token) ? null : swishQrCode($rows->token);
    break;

  case 'SWISH_STATUS':
  case 'SWISH_CANCEL':
    $order = mxLoadOrder($input);
    $payment = mxLoadPayment($order, isset($input->paymentId) ? $input->paymentId : '');
    if ($payment['STATUS'] == 'CREATED')
    {
      if ($input->iType == 'SWISH_CANCEL')
      {
        swishCancelPaymentRequest($payment['PAYMENT_ID']);
      }
      refreshSwishPayment($payment['PAYMENT_ID']);
    }
    $rows = mxPaymentStatus($payment['PAYMENT_ID']);
    break;

  case 'RENDER':
    $order = mxLoadOrder($input);
    if (!mapExportCanDownload($order) && !$isAdmin)
    {
      trigger_error('Kartan är inte betald.', E_USER_ERROR);
    }
    // The PDF is made also when the browser stops waiting
    ignore_user_abort(true);
    @set_time_limit(600);
    CommitDatabase();
    if (isset($input->stream) && $input->stream)
    {
      mxStreamStart();
    }
    $itemOrder = mapExportItemOrder($order, mxInt($input, 'item'));
    $page = mxInt($input, 'page');
    if ($page >= $itemOrder['pages'] - 1)
    {
      mapExportBuildPdf($itemOrder);
    }
    else
    {
      mapExportRenderPage($itemOrder, $page);
    }
    $rows = mapExportOrderStatus($order);
    break;

  case 'DOWNLOAD':
    $order = mxLoadOrder($input);
    if (!mapExportCanDownload($order) && !$isAdmin)
    {
      trigger_error('Kartan är inte betald.', E_USER_ERROR);
    }
    ignore_user_abort(true);
    @set_time_limit(900);
    mapExportCleanCache();
    $itemOrder = mapExportItemOrder($order, mxInt($input, 'item'));
    $file = mapExportBuildPdf($itemOrder);
    // Only the downloads of the buyer are counted, not an administrator's (admin=1)
    if (!($isAdmin && isset($input->admin)))
    {
      sqlQueryOrError(sprintf("UPDATE MAP_ORDERS SET DOWNLOADS = DOWNLOADS + 1, LAST_DOWNLOAD_DATE = NOW() WHERE ORDER_ID = %d", $order['orderId']));
    }
    CloseDatabase();
    // The PDF, not the JSON of the error handler
    while (ob_get_level() > 0)
    {
      ob_end_clean();
    }
    header('Content-Type: application/pdf');
    header('Content-Length: ' . filesize($file));
    header('Content-Disposition: attachment; filename="' . mxDownloadName($itemOrder) . '"');
    readfile($file);
    exit(0);

  case 'COURSE_OVERVIEW':
    $row = sqlFirstRow(sprintf("SELECT c.OVERVIEW FROM MAP_PACKAGE_COURSES c INNER JOIN MAP_PACKAGES p ON (c.PACKAGE_ID = p.PACKAGE_ID) " .
                               "WHERE c.COURSE_ID = %d%s", mxInt($input, 'courseId'), $isAdmin ? "" : " AND p.ACTIVE = 1"));
    CloseDatabase();
    if (is_null($row) || is_null($row['OVERVIEW']))
    {
      header("HTTP/1.0 404 Not Found");
      exit(0);
    }
    while (ob_get_level() > 0)
    {
      ob_end_clean();
    }
    header('Content-Type: image/png');
    header('Cache-Control: max-age=3600');
    echo $row['OVERVIEW'];
    exit(0);

  case 'ADMIN':
    $rows->prices = mapExportMapPrices();
    $rows->layerIds = array_keys(mapExportLayers());
    $rows->packages = mapExportLoadPackages(true);
    $rows->scales = $cMAP_EXPORT_SCALES;
    $rows->difficulties = $cMAP_EXPORT_DIFFICULTIES;
    // The areas of the maps with the year they are drawn, the club in the copyright, the break year
    $rows->areasTable = mapExportHasAreasTable();
    $rows->areas = mapExportLoadAreas(null);
    $rows->yearSettings = mapExportYearSettings();
    $rows->defaultClubName = mapExportSetting('cMAP_EXPORT_TITLE', '');
    // The maps ordered with an invoice can be handled (the columns are in the database)
    $rows->invoiceOrders = mapExportHasInvoiceColumns();
    // The printed map without a course (the packages have their own), null without the columns
    $rows->print = mapExportHasPrintColumns() ? mapExportGeneralPrint() : null;
    // The map on the page for each paper in the frames of the club, the first one first: the admin places the pages of
    // the OCAD courses in the first one and sees them in the others
    $frameIds = array();
    if (isset($input->frames) && is_array($input->frames))
    {
      foreach ($input->frames as $frameId)
      {
        if (is_string($frameId) && mapExportFrameExists($frameId) && !in_array($frameId, $frameIds, true))
        {
          $frameIds[] = $frameId;
        }
      }
    }
    if (count($frameIds) == 0)
    {
      $frameIds[] = mapExportFrameId(null);
    }
    $rows->layouts = array();
    foreach ($frameIds as $frameId)
    {
      foreach ($cMAP_EXPORT_PAPERS as $paper)
      {
        foreach ($cMAP_EXPORT_ORIENTATIONS as $orientation)
        {
          $layout = mapExportFrameLayout($paper, $orientation, $frameId);
          // reserved: what the control description must not cover (the copyright and what the frame draws on the map)
          $rows->layouts[] = array('frame' => $frameId, 'paper' => $paper, 'orientation' => $orientation,
                                   'pageWidth' => $layout['pageWidth'], 'pageHeight' => $layout['pageHeight'], 'mapX' => $layout['mapX'],
                                   'mapY' => $layout['mapY'], 'mapWidth' => $layout['mapWidth'], 'mapHeight' => $layout['mapHeight'],
                                   'reserved' => mapExportDescriptionReserved($layout));
        }
      }
    }
    $rows->maxCols = intval($cMAP_EXPORT_MAX_COLS);
    $rows->maxRows = intval($cMAP_EXPORT_MAX_ROWS);
    $rows->overlapMm = floatval($cMAP_EXPORT_OVERLAP_MM);
    break;

  case 'COURSE_SVG':
    $course = mapExportLoadCourse(mxInt($input, 'courseId'));
    if (is_null($course) || is_null($course['svg']))
    {
      trigger_error('Banan finns inte.', E_USER_ERROR);
    }
    $rows->origin = $course['svg']['origin'];
    $rows->parts = $course['svg']['parts'];
    break;

  case 'SAVE_COURSE_LAYOUTS':
    $course = mapExportLoadCourse(mxInt($input, 'courseId'));
    if (is_null($course) || is_null($course['svg']))
    {
      trigger_error('Banan finns inte.', E_USER_ERROR);
    }
    $layouts = mapExportValidCourseLayouts(isset($input->layouts) ? $input->layouts : null, count($course['svg']['parts']),
                                           mapExportPackageScales(mapExportLoadPackage($course['packageId'])));
    $whiteAreas = mapExportValidWhiteAreas(isset($input->whiteAreas) ? $input->whiteAreas : null);
    if (is_null($layouts) || count($layouts) == 0 || is_null($whiteAreas))
    {
      trigger_error('Sidorna av banan ' . $course['name'] . ' kunde inte sparas.', E_USER_ERROR);
    }
    $svg = $course['svg'];
    $svg['layouts'] = $layouts;
    // White areas over the map on all pages of the course
    if (count($whiteAreas) > 0)
    {
      $svg['whiteAreas'] = $whiteAreas;
    }
    else
    {
      unset($svg['whiteAreas']);
    }
    sqlQueryOrError(sprintf("UPDATE MAP_PACKAGE_COURSES SET CONTROLS = %s WHERE COURSE_ID = %d", mxSql(json_encode($svg)), $course['courseId']));
    $rows->packages = mapExportLoadPackages(true);
    break;

  case 'SAVE_LAYOUT_TEMPLATE':
    // Each course of the template with its own layouts (made from the template in the browser) and the white areas of
    // the template, all checked before anything is saved
    $packageId = mxInt($input, 'packageId');
    $template = mapExportValidLayoutTemplate(isset($input->template) ? $input->template : null, $packageId);
    if (is_null($template))
    {
      trigger_error('Mallen kunde inte sparas.', E_USER_ERROR);
    }
    $scales = mapExportPackageScales(mapExportLoadPackage($packageId));
    $saved = array();
    foreach (isset($input->courses) && is_array($input->courses) ? $input->courses : array() as $inputCourse)
    {
      $inputCourse = (array) $inputCourse;
      $course = mapExportLoadCourse(isset($inputCourse['courseId']) ? intval($inputCourse['courseId']) : 0);
      if (is_null($course) || is_null($course['svg']) || !in_array($course['courseId'], $template['courseIds'], true))
      {
        trigger_error('Banan finns inte i mallen.', E_USER_ERROR);
      }
      $layouts = mapExportValidCourseLayouts(isset($inputCourse['layouts']) ? $inputCourse['layouts'] : null,
                                             count($course['svg']['parts']), $scales);
      if (is_null($layouts) || count($layouts) == 0)
      {
        trigger_error('Sidorna av banan ' . $course['name'] . ' kunde inte sparas.', E_USER_ERROR);
      }
      $svg = $course['svg'];
      $svg['layouts'] = $layouts;
      unset($svg['whiteAreas']);
      if (count($template['whiteAreas']) > 0)
      {
        $svg['whiteAreas'] = $template['whiteAreas'];
      }
      $svg['layoutTemplate'] = $template;
      $saved[$course['courseId']] = $svg;
    }
    if (count($saved) != count($template['courseIds']))
    {
      trigger_error('Alla banor i mallen måste sparas.', E_USER_ERROR);
    }
    // The courses leave the templates they shared before
    mapExportLeaveLayoutTemplates($packageId, $template['courseIds']);
    foreach ($saved as $courseId => $svg)
    {
      sqlQueryOrError(sprintf("UPDATE MAP_PACKAGE_COURSES SET CONTROLS = %s WHERE COURSE_ID = %d", mxSql(json_encode($svg)), $courseId));
    }
    $rows->packages = mapExportLoadPackages(true);
    break;

  case 'LEAVE_LAYOUT_TEMPLATE':
    $course = mxLoadCourse(mxInt($input, 'courseId'));
    mapExportLeaveLayoutTemplates($course['packageId'], array($course['courseId']));
    $rows->packages = mapExportLoadPackages(true);
    break;

  case 'ADS':
    if (!mapExportHasAdsTable())
    {
      trigger_error('Tabellen MAP_ADS saknas, kör MAP_ADS-delen av mysql/patches/sportclub_patch_2.8.sql.', E_USER_ERROR);
    }
    $rows->ads = mapExportLoadAds();
    break;

  case 'SAVE_AD':
    if (!mapExportHasAdsTable())
    {
      trigger_error('Tabellen MAP_ADS saknas, kör MAP_ADS-delen av mysql/patches/sportclub_patch_2.8.sql.', E_USER_ERROR);
    }
    // An SVG (as the browser made it, see mapExportValidAdSvg), PNG or JPEG as a data url, at most 5 MB
    $image = isset($input->image) && is_string($input->image) &&
      preg_match('/^data:image\/(png|jpeg|svg\+xml);base64,(.*)$/s', $input->image, $match) ? base64_decode($match[2], true) : false;
    if ($image !== false && $match[1] == 'svg+xml')
    {
      $svg = mapExportValidAdSvg($image);
      $size = is_null($svg) ? false : array($svg['width'], $svg['height'], 'mime' => 'image/svg+xml');
    }
    else
    {
      $size = $image === false || strlen($image) > 5 * 1024 * 1024 ? false : @getimagesizefromstring($image);
    }
    if ($size === false || !in_array($size['mime'], array('image/png', 'image/jpeg', 'image/svg+xml'), true) || $size[0] < 1 ||
        $size[1] < 1)
    {
      trigger_error('Reklambilden måste vara en SVG-, PNG- eller JPEG-bild under 5 MB, och en SVG får bara ha det som kan skrivas ut.',
                    E_USER_ERROR);
    }
    $title = mxString($input, 'title', 128);
    sqlQueryOrError(sprintf("INSERT INTO MAP_ADS (TITLE, MIME, WIDTH, HEIGHT, IMAGE, CRE_DATE) VALUES (%s, %s, %d, %d, %s, NOW())",
                            mxSql($title != '' ? $title : 'Reklam'), mxSql($size['mime']), $size[0], $size[1], mxSql($image)));
    $rows->ad = array('adId' => intval(\db\mysql_insert_id()), 'title' => $title != '' ? $title : 'Reklam', 'width' => $size[0],
                      'height' => $size[1], 'mime' => $size['mime']);
    break;

  case 'DELETE_AD':
    if (!mapExportHasAdsTable())
    {
      trigger_error('Tabellen MAP_ADS saknas, kör MAP_ADS-delen av mysql/patches/sportclub_patch_2.8.sql.', E_USER_ERROR);
    }
    // The pages where it is placed skip it (mapExportAdPictures)
    sqlQueryOrError(sprintf("DELETE FROM MAP_ADS WHERE AD_ID = %d", mxInt($input, 'adId')));
    $rows->deleted = true;
    break;

  case 'SAVE_PRICES':
    // The prices of the map without a course
    $rows->prices = mapExportValidPrices(isset($input->prices) ? $input->prices : null);
    saveSetting($cMAP_EXPORT_PRICES_SETTING, $rows->prices, $user_id);
    break;

  case 'SAVE_YEAR_SETTINGS':
    $rows->yearSettings = mapExportValidYearSettings($input);
    saveSetting($cMAP_EXPORT_YEARS_SETTING, $rows->yearSettings, $user_id);
    break;

  case 'SAVE_PRINT_SETTINGS':
    if (!mapExportHasPrintColumns())
    {
      trigger_error('Kolumnerna för utskrivna kartor saknas, kör den sista delen av mysql/patches/sportclub_patch_2.8.sql.', E_USER_ERROR);
    }
    $rows->print = mapExportValidPrint(isset($input->print) ? $input->print : null);
    saveSetting($cMAP_EXPORT_PRINT_SETTING, $rows->print, $user_id);
    break;

  case 'SAVE_AREA':
  case 'DELETE_AREA':
    if (!mapExportHasAreasTable())
    {
      trigger_error('Tabellen MAP_AREAS saknas, kör den sista delen av mysql/patches/sportclub_patch_2.8.sql.', E_USER_ERROR);
    }
    $areaId = mxInt($input, 'areaId');
    if ($input->iType == 'DELETE_AREA')
    {
      // The orders keep the years of their pages, the area isn't needed to make their PDF again
      sqlQueryOrError(sprintf("DELETE FROM MAP_AREAS WHERE AREA_ID = %d", $areaId));
    }
    else
    {
      $year = mxInt($input, 'year');
      if ($year < 1900 || $year > 2100)
      {
        trigger_error('Året måste vara 1900-2100.', E_USER_ERROR);
      }
      $polygon = mapExportValidPolygon(isset($input->polygon) ? json_decode(json_encode($input->polygon), true) : null);
      if (is_null($polygon))
      {
        trigger_error('Området måste ha 3-2000 punkter (lng, lat).', E_USER_ERROR);
      }
      $layerId = mapExportLayerId(isset($input->layerId) ? $input->layerId : null);
      if ($layerId == '')
      {
        trigger_error('Kartan finns inte (cMAP_EXPORT_LAYERS).', E_USER_ERROR);
      }
      $lngs = array_column($polygon, 0);
      $lats = array_column($polygon, 1);
      $values = sprintf("LAYER_ID = %s, NAME = %s, MAP_YEAR = %d, POLYGON = %s, XMIN = %F, YMIN = %F, XMAX = %F, YMAX = %F, MOD_DATE = NOW()",
                        mxSql($layerId), invoiceSqlString(mxString($input, 'name', 128)), $year, mxSql(json_encode($polygon)), min($lngs),
                        min($lats), max($lngs), max($lats));
      if ($areaId > 0)
      {
        if (is_null(sqlFirstRow(sprintf("SELECT AREA_ID FROM MAP_AREAS WHERE AREA_ID = %d", $areaId))))
        {
          trigger_error('Området finns inte.', E_USER_ERROR);
        }
        sqlQueryOrError("UPDATE MAP_AREAS SET " . $values . sprintf(" WHERE AREA_ID = %d", $areaId));
      }
      else
      {
        sqlQueryOrError("INSERT INTO MAP_AREAS SET " . $values . ", CRE_DATE = NOW()");
        $areaId = \db\mysql_insert_id();
      }
    }
    $rows->areaId = $areaId;
    $rows->areas = mapExportLoadAreas(null);
    break;

  case 'SAVE_PACKAGE':
    $packageId = mxInt($input, 'packageId');
    $title = mxString($input, 'title', 128);
    $scale = mxInt($input, 'scale');
    $circleMm = mxFloat($input, 'circleMm', 5);
    if ($title == '')
    {
      trigger_error('Namnet på träningspaketet saknas.', E_USER_ERROR);
    }
    if ($scale < 1000 || $scale > 50000)
    {
      trigger_error('Skalan måste vara 1:1 000 - 1:50 000.', E_USER_ERROR);
    }
    if ($circleMm < 3 || $circleMm > 12)
    {
      trigger_error('Kontrollringen måste vara 3-12 mm.', E_USER_ERROR);
    }
    $values = sprintf("TITLE = %s, DESCRIPTION = %s, LAYER_ID = %s, MAP_SCALE = %d, CIRCLE_MM = %s, PRICES = %s, ACTIVE = %d, SORT_ORDER = %d, " .
                      "MOD_DATE = NOW()",
                      mxSql($title), invoiceSqlString(mxString($input, 'description', 1024)),
                      mxSql(mapExportLayerId(isset($input->layerId) ? $input->layerId : null)), $scale, number_format($circleMm, 2, '.', ''),
                      mxSql(json_encode(mapExportValidPrices(isset($input->prices) ? $input->prices : null))),
                      isset($input->active) && $input->active ? 1 : 0, mxInt($input, 'sortOrder'));
    // The group in the shop, without the column (an older database) every package is a training package
    $group = mapExportValidPackageGroup(isset($input->group) ? $input->group : null);
    if (mapExportHasPackageGroupColumn())
    {
      $values .= sprintf(", PACKAGE_GROUP = %s", mxSql($group));
    }
    elseif ($group != 'TRAINING')
    {
      trigger_error('Gruppen kan inte sparas, kör sista delen av mysql/patches/sportclub_patch_2.8.sql (PACKAGE_GROUP). ' .
                    'Utan den är alla paket träningspaket.', E_USER_ERROR);
    }
    // Printed by the club: the price per runner (null = not printed), the days before and the responsible
    if (mapExportHasPrintColumns())
    {
      $print = mapExportValidPrint(isset($input->print) ? $input->print : null);
      $values .= sprintf(", PRINT_PRICE = %s, PRINT_DAYS = %d, PRINT_EMAIL = %s",
                         is_null($print['price']) ? 'NULL' : number_format($print['price'], 2, '.', ''), $print['days'],
                         $print['email'] == '' ? 'NULL' : mxSql($print['email']));
    }
    if ($packageId > 0)
    {
      if (is_null(mapExportLoadPackage($packageId)))
      {
        trigger_error('Träningspaketet finns inte.', E_USER_ERROR);
      }
      sqlQueryOrError("UPDATE MAP_PACKAGES SET " . $values . sprintf(" WHERE PACKAGE_ID = %d", $packageId));
    }
    else
    {
      sqlQueryOrError("INSERT INTO MAP_PACKAGES SET " . $values . sprintf(", CRE_BY_USER_ID = %d, CRE_DATE = NOW()", $user_id));
      $packageId = \db\mysql_insert_id();
    }
    $rows->packages = mapExportLoadPackages(true);
    $rows->packageId = $packageId;
    break;

  case 'DELETE_PACKAGE':
    $packageId = mxInt($input, 'packageId');
    if (mapExportIsBought($packageId, null))
    {
      // It must be possible to make the PDF of what is bought again
      sqlQueryOrError(sprintf("UPDATE MAP_PACKAGES SET ACTIVE = 0, MOD_DATE = NOW() WHERE PACKAGE_ID = %d", $packageId));
      $rows->hidden = true;
    }
    else
    {
      sqlQueryOrError(sprintf("DELETE FROM MAP_PACKAGES WHERE PACKAGE_ID = %d", $packageId));
      $rows->hidden = false;
    }
    $rows->packages = mapExportLoadPackages(true);
    break;

  case 'SAVE_XML_COURSES':
    $package = mapExportLoadPackage(mxInt($input, 'packageId'));
    if (is_null($package))
    {
      trigger_error('Träningspaketet finns inte.', E_USER_ERROR);
    }
    if (!isset($input->courses) || !is_array($input->courses) || count($input->courses) == 0 || count($input->courses) > 100)
    {
      trigger_error('Välj 1-100 banor.', E_USER_ERROR);
    }
    $sortOrder = intval(sqlFirstRow(sprintf("SELECT COALESCE(MAX(SORT_ORDER), 0) AS max_order FROM MAP_PACKAGE_COURSES WHERE PACKAGE_ID = %d",
                                            $package['packageId']))['max_order']);
    foreach ($input->courses as $course)
    {
      $name = is_object($course) ? mxString($course, 'name', 128) : '';
      if ($name == '')
      {
        trigger_error('En bana saknar namn.', E_USER_ERROR);
      }
      $controls = array();
      if (isset($course->controls) && is_array($course->controls))
      {
        foreach ($course->controls as $control)
        {
          $type = is_object($control) && isset($control->type) && in_array($control->type, array('START', 'CONTROL', 'FINISH', 'CROSSING'), true)
            ? $control->type : null;
          $lng = is_object($control) ? mxFloat($control, 'lng') : null;
          $lat = is_object($control) ? mxFloat($control, 'lat') : null;
          if (is_null($type) || is_null($lng) || is_null($lat) || abs($lat) > 85 || abs($lng) > 180)
          {
            trigger_error('Banan ' . $name . ' har en kontroll utan position (lat/lng). Georeferera kartan i OCAD innan exporten.', E_USER_ERROR);
          }
          $controls[] = array('type' => $type, 'code' => mxString($control, 'code', 16), 'lng' => round($lng, 7), 'lat' => round($lat, 7));
        }
      }
      if (count($controls) < 2 || count($controls) > 300)
      {
        trigger_error('Banan ' . $name . ' måste ha 2-300 kontroller.', E_USER_ERROR);
      }
      $lngs = array_column($controls, 'lng');
      $lats = array_column($controls, 'lat');
      $sortOrder++;
      sqlQueryOrError(sprintf("INSERT INTO MAP_PACKAGE_COURSES (PACKAGE_ID, NAME, DIFFICULTY, SOURCE_TYPE, COURSE_LENGTH, CLIMB, CONTROLS, " .
                              "XMIN, YMIN, XMAX, YMAX, SORT_ORDER, COMPLETE, CRE_DATE) VALUES (%d, %s, %s, 'XML', %s, %s, %s, %F, %F, %F, %F, %d, 1, NOW())",
                              $package['packageId'], mxSql($name), invoiceSqlString(mxDifficulty($course)),
                              mxInt($course, 'length') > 0 ? mxInt($course, 'length') : 'NULL',
                              mxInt($course, 'climb') > 0 ? mxInt($course, 'climb') : 'NULL',
                              mxSql(json_encode($controls)), min($lngs), min($lats), max($lngs), max($lats), $sortOrder));
    }
    $rows->packages = mapExportLoadPackages(true);
    break;

  case 'SAVE_SVG_COURSES':
    // The courses of an OCAD file, drawn as SVG in the browser: each part (a new map after each map exchange) with what
    // is drawn of the course (mercator) and the SVG in meters from the origin
    $package = mapExportLoadPackage(mxInt($input, 'packageId'));
    if (is_null($package))
    {
      trigger_error('Träningspaketet finns inte.', E_USER_ERROR);
    }
    $origin = isset($input->origin) && is_array($input->origin) && count($input->origin) == 2 ? array_map('floatval', $input->origin) : null;
    if (is_null($origin) || abs($origin[0]) > MAP_EXPORT_HALF_WORLD || abs($origin[1]) > MAP_EXPORT_HALF_WORLD)
    {
      trigger_error('Banorna saknar georeferens.', E_USER_ERROR);
    }
    if (!isset($input->courses) || !is_array($input->courses) || count($input->courses) == 0 || count($input->courses) > 100)
    {
      trigger_error('Välj 1-100 banor.', E_USER_ERROR);
    }
    $sortOrder = intval(sqlFirstRow(sprintf("SELECT COALESCE(MAX(SORT_ORDER), 0) AS max_order FROM MAP_PACKAGE_COURSES WHERE PACKAGE_ID = %d",
                                            $package['packageId']))['max_order']);
    $rowsToSave = array();
    foreach ($input->courses as $course)
    {
      $name = is_object($course) ? mxString($course, 'name', 128) : '';
      if ($name == '')
      {
        trigger_error('En bana saknar namn.', E_USER_ERROR);
      }
      $parts = array();
      if (isset($course->parts) && is_array($course->parts))
      {
        foreach ($course->parts as $part)
        {
          $extent = is_object($part) && isset($part->extent) && is_array($part->extent) && count($part->extent) == 4
            ? array_map('floatval', $part->extent) : null;
          $svg = is_object($part) && isset($part->svg) ? mapExportValidCourseSvg($part->svg) : null;
          if (is_null($extent) || $extent[0] >= $extent[2] || $extent[1] >= $extent[3] || abs($extent[0]) > MAP_EXPORT_HALF_WORLD ||
              abs($extent[2]) > MAP_EXPORT_HALF_WORLD || abs($extent[1]) > MAP_EXPORT_HALF_WORLD || abs($extent[3]) > MAP_EXPORT_HALF_WORLD ||
              is_null($svg))
          {
            trigger_error('Banan ' . $name . ' kunde inte läsas.', E_USER_ERROR);
          }
          // The control description of the part: boxes from (0, 0) to (8, rows)
          $description = null;
          if (isset($part->description) && is_object($part->description))
          {
            $descriptionSvg = isset($part->description->svg) ? mapExportValidCourseSvg($part->description->svg) : null;
            $descriptionRows = mxInt($part->description, 'rows');
            if (is_null($descriptionSvg) || $descriptionRows < 1 || $descriptionRows > 200)
            {
              trigger_error('Kontrollbeskrivningen av banan ' . $name . ' kunde inte läsas.', E_USER_ERROR);
            }
            $description = array('svg' => $descriptionSvg, 'rows' => $descriptionRows);
          }
          // The start, the controls and the finish in the order of the course (Google Mercator), for placing the pages
          $points = array();
          if (isset($part->points) && is_array($part->points))
          {
            foreach (array_slice($part->points, 0, 500) as $point)
            {
              if (is_array($point) && count($point) == 2 && is_numeric($point[0]) && is_numeric($point[1]) &&
                  abs($point[0]) <= MAP_EXPORT_HALF_WORLD && abs($point[1]) <= MAP_EXPORT_HALF_WORLD)
              {
                $points[] = array(round(floatval($point[0]), 1), round(floatval($point[1]), 1));
              }
            }
          }
          $parts[] = array('extent' => $extent, 'svg' => $svg, 'description' => $description, 'points' => $points);
        }
      }
      if (count($parts) == 0 || count($parts) > 20)
      {
        trigger_error('Banan ' . $name . ' måste ha 1-20 delar.', E_USER_ERROR);
      }
      // courseId: the course replaces an OCAD course of the package with as many parts, which keeps its pages and the
      // places of its control descriptions in every scale and paper, its white areas, template and advertisements
      $replaced = null;
      if (mxInt($course, 'courseId') > 0)
      {
        $replaced = mapExportLoadCourse(mxInt($course, 'courseId'));
        if (is_null($replaced) || $replaced['packageId'] != $package['packageId'] || is_null($replaced['svg']))
        {
          trigger_error('Banan som ska ersättas finns inte i träningspaketet.', E_USER_ERROR);
        }
        if (count($replaced['svg']['parts']) != count($parts))
        {
          trigger_error('Banan ' . $name . ' har ' . count($parts) . ' delar, ' . $replaced['name'] . ' har ' . count($replaced['svg']['parts']) .
                        '. Den kan inte ersättas, lägg till den som en ny bana.', E_USER_ERROR);
        }
        $layouts = isset($replaced['svg']['layouts']) ? $replaced['svg']['layouts'] : array();
      }
      else
      {
        // How the course is printed in each scale and paper, from the browser
        $layouts = mapExportValidCourseLayouts(isset($course->layouts) ? $course->layouts : array(), count($parts),
                                               mapExportPackageScales($package));
      }
      if (is_null($layouts))
      {
        trigger_error('Sidorna av banan ' . $name . ' kunde inte sparas.', E_USER_ERROR);
      }
      // A relay course (forks, leg variations): each map is drawn from the parts with all variants
      $relay = null;
      if (isset($course->relay) && !is_null($course->relay))
      {
        $relay = mapExportValidRelay($course->relay, count($parts));
        if (is_null($relay))
        {
          trigger_error('Stafetten ' . $name . ' kunde inte läsas.', E_USER_ERROR);
        }
      }
      // A replaced course keeps everything else of its own (white areas, template, ...)
      $controls = is_null($replaced) ? array() : $replaced['svg'];
      $controls['origin'] = $origin;
      $controls['parts'] = $parts;
      $controls['layouts'] = $layouts;
      unset($controls['relay']);
      if (!is_null($relay))
      {
        $controls['relay'] = $relay;
      }
      $extents = array_column($parts, 'extent');
      $rowsToSave[] = array($name, mxDifficulty($course), mxInt($course, 'length'), mxInt($course, 'climb'),
                            json_encode($controls), min(array_column($extents, 0)),
                            min(array_column($extents, 1)), max(array_column($extents, 2)), max(array_column($extents, 3)),
                            is_null($replaced) ? 0 : $replaced['courseId']);
    }
    foreach ($rowsToSave as $row)
    {
      list($name, $difficulty, $length, $climb, $controls, $xmin, $ymin, $xmax, $ymax, $replacedId) = $row;
      if ($replacedId > 0)
      {
        sqlQueryOrError(sprintf("UPDATE MAP_PACKAGE_COURSES SET NAME = %s, DIFFICULTY = %s, COURSE_LENGTH = %s, CLIMB = %s, CONTROLS = %s, " .
                                "XMIN = %F, YMIN = %F, XMAX = %F, YMAX = %F WHERE COURSE_ID = %d",
                                mxSql($name), invoiceSqlString($difficulty), $length > 0 ? $length : 'NULL', $climb > 0 ? $climb : 'NULL',
                                mxSql($controls), mapExportLng($xmin), mapExportLat($ymin), mapExportLng($xmax), mapExportLat($ymax),
                                $replacedId));
        continue;
      }
      $sortOrder++;
      sqlQueryOrError(sprintf("INSERT INTO MAP_PACKAGE_COURSES (PACKAGE_ID, NAME, DIFFICULTY, SOURCE_TYPE, COURSE_LENGTH, CLIMB, CONTROLS, " .
                              "XMIN, YMIN, XMAX, YMAX, SORT_ORDER, COMPLETE, CRE_DATE) VALUES (%d, %s, %s, 'SVG', %s, %s, %s, %F, %F, %F, %F, %d, 1, NOW())",
                              $package['packageId'], mxSql($name), invoiceSqlString($difficulty), $length > 0 ? $length : 'NULL',
                              $climb > 0 ? $climb : 'NULL', mxSql($controls), mapExportLng($xmin), mapExportLat($ymin), mapExportLng($xmax),
                              mapExportLat($ymax), $sortOrder));
    }
    $rows->packages = mapExportLoadPackages(true);
    break;

  case 'SAVE_PNG_COURSE':
    $package = mapExportLoadPackage(mxInt($input, 'packageId'));
    if (is_null($package))
    {
      trigger_error('Träningspaketet finns inte.', E_USER_ERROR);
    }
    $name = mxString($input, 'name', 128);
    $left = mxFloat($input, 'left');
    $top = mxFloat($input, 'top');
    $pixelSize = mxFloat($input, 'pixelSize');
    $width = mxInt($input, 'width');
    $height = mxInt($input, 'height');
    if ($name == '')
    {
      trigger_error('Banan saknar namn.', E_USER_ERROR);
    }
    if (is_null($left) || is_null($top) || abs($left) > MAP_EXPORT_HALF_WORLD || abs($top) > MAP_EXPORT_HALF_WORLD ||
        is_null($pixelSize) || $pixelSize <= 0.01 || $pixelSize > 100 || $width <= 0 || $height <= 0 || $width > 100000 || $height > 100000)
    {
      trigger_error('Felaktig georeferens (.pgw), PNG-filen måste vara i Google Mercator (EPSG:3857).', E_USER_ERROR);
    }
    $overview = isset($input->overview) && is_string($input->overview) ? base64_decode($input->overview, true) : false;
    if ($overview === false || is_null(mapExportPngInfo($overview)))
    {
      trigger_error('Översiktsbilden saknas.', E_USER_ERROR);
    }
    $sortOrder = intval(sqlFirstRow(sprintf("SELECT COALESCE(MAX(SORT_ORDER), 0) AS max_order FROM MAP_PACKAGE_COURSES WHERE PACKAGE_ID = %d",
                                            $package['packageId']))['max_order']) + 1;
    sqlQueryOrError(sprintf("INSERT INTO MAP_PACKAGE_COURSES (PACKAGE_ID, NAME, DIFFICULTY, SOURCE_TYPE, IMAGE_LEFT, IMAGE_TOP, IMAGE_PIXEL_SIZE, " .
                            "IMAGE_WIDTH, IMAGE_HEIGHT, OVERVIEW, XMIN, YMIN, XMAX, YMAX, SORT_ORDER, COMPLETE, CRE_DATE) " .
                            "VALUES (%d, %s, %s, 'PNG', %F, %F, %F, %d, %d, %s, %F, %F, %F, %F, %d, 0, NOW())",
                            $package['packageId'], mxSql($name), invoiceSqlString(mxDifficulty($input)), $left, $top, $pixelSize, $width, $height,
                            mxSql($overview), mapExportLng($left), mapExportLat($top - $height * $pixelSize), mapExportLng($left + $width * $pixelSize),
                            mapExportLat($top), $sortOrder));
    $rows->courseId = \db\mysql_insert_id();
    break;

  case 'ADD_COURSE_IMAGE':
    $course = mxLoadCourse(mxInt($input, 'courseId'));
    $x = mxInt($input, 'x', -1);
    $y = mxInt($input, 'y', -1);
    $image = isset($input->image) && is_string($input->image) ? base64_decode($input->image, true) : false;
    $info = $image === false ? null : mapExportPngInfo($image);
    if ($course['sourceType'] != 'PNG' || is_null($course['image']) || is_null($info) || $x < 0 || $y < 0 ||
        $info['width'] > $cMAP_EXPORT_CHUNK_SIZE || $info['height'] > $cMAP_EXPORT_CHUNK_SIZE ||
        $x + $info['width'] > $course['image']['width'] || $y + $info['height'] > $course['image']['height'])
    {
      trigger_error('Felaktig bild av banan.', E_USER_ERROR);
    }
    sqlQueryOrError(sprintf("REPLACE INTO MAP_PACKAGE_COURSE_IMAGES (COURSE_ID, X0, Y0, WIDTH, HEIGHT, IMAGE) VALUES (%d, %d, %d, %d, %d, %s)",
                            $course['courseId'], $x, $y, $info['width'], $info['height'], mxSql($image)));
    $rows->saved = true;
    break;

  case 'COMPLETE_COURSE':
    $course = mxLoadCourse(mxInt($input, 'courseId'));
    // The extent of what is drawn (lng/lat), the image is often larger
    $extent = array(mxFloat($input, 'xmin'), mxFloat($input, 'ymin'), mxFloat($input, 'xmax'), mxFloat($input, 'ymax'));
    $extentSql = in_array(null, $extent, true) ? "" : vsprintf(", XMIN = %F, YMIN = %F, XMAX = %F, YMAX = %F", $extent);
    sqlQueryOrError(sprintf("UPDATE MAP_PACKAGE_COURSES SET COMPLETE = 1%s WHERE COURSE_ID = %d", $extentSql, $course['courseId']));
    $rows->packages = mapExportLoadPackages(true);
    break;

  case 'UPDATE_COURSE':
    $course = mxLoadCourse(mxInt($input, 'courseId'));
    $name = mxString($input, 'name', 128);
    if ($name == '')
    {
      trigger_error('Banan saknar namn.', E_USER_ERROR);
    }
    sqlQueryOrError(sprintf("UPDATE MAP_PACKAGE_COURSES SET NAME = %s, DIFFICULTY = %s, SORT_ORDER = %d WHERE COURSE_ID = %d",
                            mxSql($name), invoiceSqlString(mxDifficulty($input)), mxInt($input, 'sortOrder', $course['sortOrder']),
                            $course['courseId']));
    $rows->packages = mapExportLoadPackages(true);
    break;

  case 'DELETE_COURSE':
    $course = mxLoadCourse(mxInt($input, 'courseId'));
    if (mapExportIsBought(null, $course['courseId']))
    {
      trigger_error('Banan är köpt och kan inte tas bort (den behövs för att göra kartan igen). Dölj träningspaketet i stället.', E_USER_ERROR);
    }
    // The other courses no longer share their template with it
    mapExportLeaveLayoutTemplates($course['packageId'], array($course['courseId']));
    sqlQueryOrError(sprintf("DELETE FROM MAP_PACKAGE_COURSES WHERE COURSE_ID = %d", $course['courseId']));
    $rows->packages = mapExportLoadPackages(true);
    break;

  case 'ORDERS':
    $search = mxString($input, 'search', 64);
    $where = "WHERE o.STATUS IN ('PAID', 'FREE', 'ADMIN') ";
    if ($search != '')
    {
      $orderId = preg_match('/^\s*[Kk]?\s*(\d+)\s*$/', $search, $match) ? intval($match[1]) : 0;
      $where = sprintf("WHERE (o.ORDER_ID = %d OR o.SWISH_PAYMENT_ID = %s OR s.PAYMENT_REFERENCE = %s OR o.ORDER_ID IN " .
                       "(SELECT p.MAP_ORDER_ID FROM SWISH_PAYMENTS p WHERE p.PAYMENT_ID = %s OR p.PAYMENT_REFERENCE = %s)) ",
                       $orderId, mxSql(strtoupper($search)), mxSql($search), mxSql(strtoupper($search)), mxSql($search));
    }
    $rows->orders = array();
    $result = sqlQueryOrError($cMAP_EXPORT_ORDER_SELECT . $where . "ORDER BY o.ORDER_ID DESC LIMIT 100");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $order = mapExportOrderFromRow($row);
      // The items to download
      $order['items'] = array_map(function ($iItem) {
        return array('title' => $iItem['title'], 'pages' => $iItem['pages']);
      }, $order['parameters']['items']);
      unset($order['parameters']);
      $rows->orders[] = $order;
    }
    \db\mysql_free_result($result);
    break;

  default:
    trigger_error('Felaktig parameter "iType".', E_USER_ERROR);
}

CloseDatabase();

ini_set('precision', 20);
ini_set('serialize_precision', 14);
if ($mxStreaming)
{
  $json = json_encode($rows);
  mxStreamSend('#result ' . strlen($json) . "\n" . $json);
  exit(0);
}
header("Content-Type: application/json");
echo json_encode($rows);
?>
