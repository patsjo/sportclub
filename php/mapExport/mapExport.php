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
//#                   course, frame, paper, scale, copies):  #
//#                   the pages, the price and how much of   #
//#                   each page has the map, an error per    #
//#                   item                                   #
//#   PREVIEW         as QUOTE, the pages as SVG             #
//#   ORDER           as QUOTE, a new order (an              #
//#                   administrator doesn't pay: ADMIN)      #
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
//#  For administrators:                                     #
//#   ADMIN           the packages (also hidden), prices     #
//#   SAVE_PRICES     prices (the map without a course)      #
//#   SAVE_PACKAGE    packageId (0 = new), title,            #
//#                   description, scale, circleMm, prices,  #
//#                   active, sortOrder                      #
//#   DELETE_PACKAGE  packageId (hidden when it is bought)   #
//#   SAVE_XML_COURSES packageId, courses (name, difficulty, #
//#                   length, climb, controls)               #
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
//# The quote, the preview and the order take osm (true =    #
//# OpenStreetMap where the orienteering map isn't drawn).   #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-29  PatSjo  Initial version                      #
//# 2026-12-02  PatSjo  OpenStreetMap, the years of the maps #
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
$cMAP_EXPORT_SCALES = array(15000, 10000, 7500, 4000, 3000);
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
if ($isGet && !in_array($input->iType, array('DOWNLOAD', 'COURSE_OVERVIEW', 'EXAMPLE', 'FRAME_EXAMPLE'), true))
{
  trigger_error('Felaktig parameter "iType".', E_USER_ERROR);
}

OpenDatabase();
$isAdmin = $user_id > 0 && ValidGroup($cADMIN_GROUP_ID);
$adminTypes = array('ADMIN', 'SAVE_PRICES', 'SAVE_PACKAGE', 'DELETE_PACKAGE', 'SAVE_XML_COURSES', 'SAVE_PNG_COURSE', 'ADD_COURSE_IMAGE',
                    'COMPLETE_COURSE', 'UPDATE_COURSE', 'DELETE_COURSE', 'ORDERS', 'SAVE_AREA', 'DELETE_AREA', 'SAVE_YEAR_SETTINGS');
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
          $rows->layouts[] = array('frame' => $frameId, 'paper' => $paper, 'orientation' => $orientation, 'pageWidth' => $layout['pageWidth'],
                                   'pageHeight' => $layout['pageHeight'], 'mapWidth' => $layout['mapWidth'], 'mapHeight' => $layout['mapHeight']);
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
    $rows->packages = mapExportLoadPackages(false);
    foreach ($rows->packages as $index => $package)
    {
      $years = mapExportPackageYears($package);
      $rows->packages[$index]['years'] = is_null($years) ? null : array('from' => $years[0], 'to' => $years[1]);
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
    // Orders that were never paid are removed after a week
    sqlQueryOrError("DELETE FROM MAP_ORDERS WHERE STATUS = 'UNPAID' AND CRE_DATE < DATE_SUB(NOW(), INTERVAL 7 DAY) " .
                    "AND NOT EXISTS (SELECT 1 FROM SWISH_PAYMENTS s WHERE s.MAP_ORDER_ID = MAP_ORDERS.ORDER_ID)");
    $token = bin2hex(random_bytes(16));
    // An administrator doesn't pay, the price is saved but nothing is paid
    $status = $valid['amount'] <= 0 ? 'FREE' : ($isAdmin ? 'ADMIN' : 'UNPAID');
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
    $rows = mapExportOrderStatus(mapExportLoadOrder(\db\mysql_insert_id(), $token));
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
    $circleMm = mxFloat($input, 'circleMm', 6);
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
