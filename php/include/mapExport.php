<?php
//############################################################
//# File:    mapExport.php                                   #
//# Created: 2026-11-29                                      #
//# Author:  Patrik Sjokvist                                 #
//# -------------------------------------------------------- #
//# Buy and download the orienteering map as a PDF, see      #
//# README "Buy maps". The whole PDF is made on the server   #
//# from the tiles on disk (the configuration is at the top  #
//# of mapExport/mapExport.php), so the best zoom level can  #
//# be readable only by the server (0600).                   #
//#  - The pages: up to 8 pages in a grid that overlap 10 mm #
//#  - The price: pages * (base + (copies - 1) * copy), per  #
//#    quality (zoom) and paper (A4/A3), 0 = free            #
//#  - The high quality from the vector maps (made from the  #
//#    OCAD maps, see mapExportDrawVectors) where they are   #
//#  - Training packages with courses: IOF XML 3.0 (drawn    #
//#    in purple) or a georeferenced PNG (pieces of it in    #
//#    the database, laid on the map)                        #
//#  - OpenStreetMap where the orienteering map isn't drawn  #
//#    (the buyer chooses it) when at least 100 m² of it is  #
//#    seen, then "© OpenStreetMap contributors" on the page #
//#  - Each page of the PDF is georeferenced, no layers      #
//#  - The map is also seen through the holes in the frame   #
//#  - The areas of the maps with the year they are drawn    #
//#    (MAP_AREAS): "© club 2008–2024" on each page, and a   #
//#    page with < 25 % drawn after the break year has the   #
//#    price of the older maps                               #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-29  PatSjo  Initial version                      #
//# 2026-11-30  PatSjo  Vector maps in the high quality      #
//# 2026-12-02  PatSjo  OpenStreetMap, the years of the maps #
//# 2026-12-04  PatSjo  Layers, georeferenced pages, at      #
//#                     least 100 m² of OpenStreetMap        #
//# 2026-12-08  PatSjo  No layers, the map in frame holes    #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapExportPdf.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapExportFrame.php");

define('MAP_EXPORT_EARTH_RADIUS', 6378137);
define('MAP_EXPORT_HALF_WORLD', M_PI * MAP_EXPORT_EARTH_RADIUS);
// The colour of the courses (purple)
define('MAP_EXPORT_COURSE_COLOR', '#A626FF');
// The colour of the map where it isn't drawn when OpenStreetMap fills it: it is transparent in the PDF (a colour key
// mask) and OpenStreetMap is under it. Almost white, so a half transparent edge pixel of a tile is almost white as
// before, and no orienteering map has exactly this colour.
define('MAP_EXPORT_OSM_KEY', 0xFFFEFF);
define('MAP_EXPORT_OSM_ATTRIBUTION', '© OpenStreetMap contributors');
// OpenStreetMap is drawn on a page (and the page gets MAP_EXPORT_OSM_ATTRIBUTION) only when at least this much of it
// (m² on the ground) is seen, a few edge pixels of the map aren't worth it
define('MAP_EXPORT_OSM_MIN_AREA', 100);
// A page has the price of the newer maps when at least this much (%) of the whole page is drawn after the break
// year, else the price of the older maps
define('MAP_EXPORT_NEW_MIN_PERCENT', 25);

$cMAP_EXPORT_PAPERS = array('A4', 'A3');
$cMAP_EXPORT_ORIENTATIONS = array('PORTRAIT', 'LANDSCAPE');
$cMAP_EXPORT_QUALITIES = array('BASE', 'GOOD');
// The difficulties (colours) of the courses, the same as in the results
$cMAP_EXPORT_DIFFICULTIES = array('Grön', 'Vit', 'Gul', 'Orange', 'Röd', 'Violett', 'Blå', 'Svart');
$cMAP_EXPORT_PRICES_SETTING = 'MAP_EXPORT_PRICES';
// The club in the copyright, the break year and the prices of the older maps (JSON)
$cMAP_EXPORT_YEARS_SETTING = 'MAP_EXPORT_YEARS';
// The map without a course printed by the club: the price per runner, the days before and the responsible (JSON)
$cMAP_EXPORT_PRINT_SETTING = 'MAP_EXPORT_PRINT';
$cMAP_EXPORT_MAX_COPIES = 100;
// The size of a piece of a course PNG in the database
$cMAP_EXPORT_CHUNK_SIZE = 1024;

// Tells how far the work has come (cMAP_EXPORT_PROGRESS, a function: step, index, total), e.g. the strips of a map
function mapExportReportProgress($iStep, $iIndex, $iTotal)
{
  if (isset($GLOBALS['cMAP_EXPORT_PROGRESS']) && is_callable($GLOBALS['cMAP_EXPORT_PROGRESS']))
  {
    call_user_func($GLOBALS['cMAP_EXPORT_PROGRESS'], $iStep, $iIndex, $iTotal);
  }
}

function mapExportSetting($iName, $iDefault = null)
{
  return isset($GLOBALS[$iName]) ? $GLOBALS[$iName] : $iDefault;
}

// ##########################################################
// # Coordinates, Google Mercator (EPSG:3857) as the tiles    #
// ##########################################################

function mapExportMercatorX($iLng)
{
  return deg2rad($iLng) * MAP_EXPORT_EARTH_RADIUS;
}

function mapExportMercatorY($iLat)
{
  $lat = max(-85, min(85, $iLat));
  return MAP_EXPORT_EARTH_RADIUS * log(tan(M_PI / 4 + deg2rad($lat) / 2));
}

function mapExportLng($iX)
{
  return rad2deg($iX / MAP_EXPORT_EARTH_RADIUS);
}

function mapExportLat($iY)
{
  return rad2deg(2 * atan(exp($iY / MAP_EXPORT_EARTH_RADIUS)) - M_PI / 2);
}

// Mercator meters per pixel of the zoom level
function mapExportResolution($iZoom)
{
  return 2 * MAP_EXPORT_HALF_WORLD / (256 * pow(2, $iZoom));
}

// The resolution on the paper (dots per inch) of the zoom level at the scale
function mapExportDpi($iZoom, $iScale, $iLat)
{
  $groundMetersPerPixel = mapExportResolution($iZoom) * cos(deg2rad($iLat));
  return 25.4 * $iScale / ($groundMetersPerPixel * 1000);
}

// The zoom levels of the qualities (cMAP_EXPORT_ZOOM_BASE and cMAP_EXPORT_ZOOM_GOOD at the top of mapExport.php)
function mapExportZoomLevels()
{
  $base = intval(mapExportSetting('cMAP_EXPORT_ZOOM_BASE', 16));
  return array('BASE' => $base, 'GOOD' => max($base, intval(mapExportSetting('cMAP_EXPORT_ZOOM_GOOD', 18))));
}

// The zoom level of the quality. A lower level when it is still enough (e.g. 1:15 000 needs no level 18).
function mapExportZoom($iQuality, $iScale, $iLat)
{
  $zoomLevels = mapExportZoomLevels();
  $base = $zoomLevels['BASE'];
  $zoom = $zoomLevels[$iQuality == 'GOOD' ? 'GOOD' : 'BASE'];
  $enough = floatval(mapExportSetting('cMAP_EXPORT_ENOUGH_DPI', 500));
  while ($zoom - 1 >= $base && mapExportDpi($zoom - 1, $iScale, $iLat) >= $enough)
  {
    $zoom--;
  }
  return $zoom;
}

// ##########################################################
// # The pages                                                #
// ##########################################################

// The pages in a grid around the center, each with its rectangle in mercator (top > bottom). The neighbouring pages
// overlap with cMAP_EXPORT_OVERLAP_MM on the paper. The page index goes row by row from the upper left.
function mapExportGrid($iLayout, $iScale, $iLng, $iLat, $iCols, $iRows)
{
  $overlap = floatval(mapExportSetting('cMAP_EXPORT_OVERLAP_MM', 10));
  // Mercator meters per mm on the paper, the same for all pages (the center of the grid)
  $metersPerMm = $iScale / 1000 / cos(deg2rad($iLat));
  $width = $iLayout['mapWidth'] * $metersPerMm;
  $height = $iLayout['mapHeight'] * $metersPerMm;
  $stepX = ($iLayout['mapWidth'] - $overlap) * $metersPerMm;
  $stepY = ($iLayout['mapHeight'] - $overlap) * $metersPerMm;
  $totalWidth = $width + ($iCols - 1) * $stepX;
  $totalHeight = $height + ($iRows - 1) * $stepY;
  $left = mapExportMercatorX($iLng) - $totalWidth / 2;
  $top = mapExportMercatorY($iLat) + $totalHeight / 2;
  $pages = array();
  for ($row = 0; $row < $iRows; $row++)
  {
    for ($col = 0; $col < $iCols; $col++)
    {
      $pageLeft = $left + $col * $stepX;
      $pageTop = $top - $row * $stepY;
      $pages[] = array(
        'index' => $row * $iCols + $col,
        'col' => $col,
        'row' => $row,
        'left' => $pageLeft,
        'top' => $pageTop,
        'right' => $pageLeft + $width,
        'bottom' => $pageTop - $height
      );
    }
  }
  return array('metersPerMm' => $metersPerMm, 'pages' => $pages);
}

// Mercator to mm on the page
function mapExportPageMm($iLayout, $iPage, $iMetersPerMm, $iX, $iY)
{
  return array($iLayout['mapX'] + ($iX - $iPage['left']) / $iMetersPerMm, $iLayout['mapY'] + ($iPage['top'] - $iY) / $iMetersPerMm);
}

// ##########################################################
// # Prices                                                   #
// ##########################################################

function mapExportDefaultPrices()
{
  $prices = array();
  foreach (array('BASE', 'GOOD') as $quality)
  {
    foreach (array('A4', 'A3') as $paper)
    {
      $prices[$quality][$paper] = array('available' => true, 'base' => 0, 'copy' => 0);
    }
  }
  return $prices;
}

// The prices from the input (or the database), what is missing or wrong is the default (free)
function mapExportValidPrices($iPrices)
{
  $input = json_decode(json_encode($iPrices), true);
  $prices = mapExportDefaultPrices();
  foreach ($prices as $quality => $papers)
  {
    foreach ($papers as $paper => $price)
    {
      if (!isset($input[$quality][$paper]) || !is_array($input[$quality][$paper]))
      {
        continue;
      }
      $value = $input[$quality][$paper];
      $prices[$quality][$paper] = array(
        'available' => !isset($value['available']) || $value['available'] === true || $value['available'] === 1 || $value['available'] === '1',
        'base' => isset($value['base']) && is_numeric($value['base']) ? max(0, min(100000, round(floatval($value['base']), 2))) : 0,
        'copy' => isset($value['copy']) && is_numeric($value['copy']) ? max(0, min(100000, round(floatval($value['copy']), 2))) : 0
      );
    }
  }
  return $prices;
}

// The price of the map without a course
function mapExportMapPrices()
{
  global $cMAP_EXPORT_PRICES_SETTING;
  return mapExportValidPrices(getSetting($cMAP_EXPORT_PRICES_SETTING));
}

// pages * (base + (copies - 1) * copy), the first copy is in the base price. Null when it isn't sold.
function mapExportPrice($iPrices, $iQuality, $iPaper, $iPages, $iCopies)
{
  if (!isset($iPrices[$iQuality][$iPaper]) || !$iPrices[$iQuality][$iPaper]['available'])
  {
    return null;
  }
  $price = $iPrices[$iQuality][$iPaper];
  return round($iPages * ($price['base'] + max(0, $iCopies - 1) * $price['copy']), 2);
}

// The club in the copyright ('' = cMAP_EXPORT_TITLE), the break year (null = one price for all maps) and the prices of
// a page with less than MAP_EXPORT_NEW_MIN_PERCENT drawn after the break year (what is sold is decided by the prices
// of the map)
function mapExportValidYearSettings($iInput)
{
  $input = json_decode(json_encode($iInput), true);
  $breakYear = isset($input['breakYear']) && is_numeric($input['breakYear']) ? intval($input['breakYear']) : null;
  if (!is_null($breakYear) && ($breakYear < 1900 || $breakYear > 2100))
  {
    $breakYear = null;
  }
  return array(
    'clubName' => isset($input['clubName']) ? mapExportText($input['clubName'], 64) : '',
    'breakYear' => $breakYear,
    'oldPrices' => mapExportValidPrices(isset($input['oldPrices']) ? $input['oldPrices'] : null)
  );
}

// Read once per request (every page needs the club)
function mapExportYearSettings()
{
  global $cMAP_EXPORT_YEARS_SETTING;
  static $settings = null;
  if (is_null($settings))
  {
    $settings = mapExportValidYearSettings(getSetting($cMAP_EXPORT_YEARS_SETTING));
  }
  return $settings;
}

// The prices of the older maps (only the map without a course): array('breakYear', 'prices', 'newMinPercent'), null
// when there is no break year
function mapExportOldPrices()
{
  $settings = mapExportYearSettings();
  return is_null($settings['breakYear']) ? null : array('breakYear' => $settings['breakYear'], 'prices' => $settings['oldPrices'],
                                                        'newMinPercent' => MAP_EXPORT_NEW_MIN_PERCENT);
}

// The club in "© OK Orion 2008–2024"
function mapExportClubName()
{
  $settings = mapExportYearSettings();
  return $settings['clubName'] != '' ? $settings['clubName'] : mapExportSetting('cMAP_EXPORT_TITLE', '');
}

// "2008–2024", or "2019" when it is one year
function mapExportYearsText($iYears)
{
  return $iYears[0] == $iYears[1] ? strval($iYears[0]) : $iYears[0] . '–' . $iYears[1];
}

// ##########################################################
// # The map from the tiles                                   #
// ##########################################################

// The layers that can be bought (cMAP_EXPORT_LAYERS, layerId => the tiles on the server)
function mapExportLayers()
{
  $layers = mapExportSetting('cMAP_EXPORT_LAYERS', array());
  return is_array($layers) ? $layers : array();
}

// The layer, the first one when it is missing or unknown (e.g. an old order)
function mapExportLayerId($iLayerId)
{
  $layers = mapExportLayers();
  if (is_string($iLayerId) && isset($layers[$iLayerId]))
  {
    return $iLayerId;
  }
  $ids = array_keys($layers);
  return count($ids) > 0 ? $ids[0] : '';
}

function mapExportTileFile($iLayerId, $iZoom, $iX, $iY)
{
  $layers = mapExportLayers();
  $template = isset($layers[$iLayerId]) ? $layers[$iLayerId] : '';
  return $template == '' ? '' : str_replace(array('{z}', '{x}', '{y}'), array($iZoom, $iX, $iY), $template);
}

// The map in the pixel window [$iPx0, $iPx1) x [$iPy0, $iPy1) of the zoom level, as a true colour GD image on white
// (or on $iBackground, e.g. MAP_EXPORT_OSM_KEY). $iCourseImages are laid on the map (multiplied, as purple print over
// the map). $iTileCache keeps the tiles that the next window also needs ("x,y" => GD image), the caller removes them.
// $iSkipTile (a function: x, y) tells the tiles that aren't needed (under a vector map), they are not read. $iHoles
// (an object with the arrays cells and checked, and window: the pixel window of the whole page) gets the tiles
// ("x,y" => the pixels of the holes in the window) where the map isn't drawn: missing or with transparent pixels,
// OpenStreetMap fills them.
function mapExportRasterWindow($iLayerId, $iZoom, $iPx0, $iPy0, $iPx1, $iPy1, $iCourseImages, &$iTileCache = null, $iSkipTile = null,
                               $iBackground = 0xFFFFFF, $iHoles = null)
{
  $width = $iPx1 - $iPx0;
  $height = $iPy1 - $iPy0;
  $image = imagecreatetruecolor($width, $height);
  imagefill($image, 0, 0, imagecolorallocate($image, ($iBackground >> 16) & 0xFF, ($iBackground >> 8) & 0xFF, $iBackground & 0xFF));
  imagealphablending($image, true);
  $tiles = intval(pow(2, $iZoom));
  for ($ty = intval(floor($iPy0 / 256)); $ty * 256 < $iPy1; $ty++)
  {
    for ($tx = intval(floor($iPx0 / 256)); $tx * 256 < $iPx1; $tx++)
    {
      // $iSkipTile: true = not read, 'holes' = read only for the holes of OpenStreetMap (not drawn)
      $skip = is_null($iSkipTile) ? false : call_user_func($iSkipTile, $tx, $ty);
      if ($tx < 0 || $ty < 0 || $tx >= $tiles || $ty >= $tiles || $skip === true)
      {
        continue;
      }
      $key = $tx . ',' . $ty;
      if (is_array($iTileCache) && array_key_exists($key, $iTileCache))
      {
        $tile = $iTileCache[$key];
      }
      else
      {
        $file = mapExportTileFile($iLayerId, $iZoom, $tx, $ty);
        $tile = $file != '' && is_file($file) ? @imagecreatefrompng($file) : false;
        if (is_array($iTileCache))
        {
          $iTileCache[$key] = $tile;
        }
      }
      if (!is_null($iHoles) && !isset($iHoles->checked[$key]))
      {
        $iHoles->checked[$key] = true;
        $pixels = mapExportTileHolePixels($tile, $tx, $ty, isset($iHoles->window) ? $iHoles->window : array($iPx0, $iPy0, $iPx1, $iPy1));
        if ($pixels > 0)
        {
          $iHoles->cells[$key] = $pixels;
        }
      }
      if ($tile === false)
      {
        continue;
      }
      if ($skip === 'holes')
      {
        if (!is_array($iTileCache))
        {
          mapExportImageDestroy($tile);
        }
        continue;
      }
      // The part of the tile in the window, the tile is laid exactly at its pixels
      $srcX = max(0, $iPx0 - $tx * 256);
      $srcY = max(0, $iPy0 - $ty * 256);
      $dstX = max(0, $tx * 256 - $iPx0);
      $dstY = max(0, $ty * 256 - $iPy0);
      $copyWidth = min(imagesx($tile) - $srcX, $width - $dstX);
      $copyHeight = min(imagesy($tile) - $srcY, $height - $dstY);
      if ($copyWidth > 0 && $copyHeight > 0)
      {
        imagecopy($image, $tile, $dstX, $dstY, $srcX, $srcY, $copyWidth, $copyHeight);
      }
      if (!is_array($iTileCache))
      {
        mapExportImageDestroy($tile);
      }
    }
  }
  if (!is_null($iCourseImages))
  {
    mapExportCompositeCourse($image, $iZoom, $iPx0, $iPy0, $iCourseImages);
  }
  return $image;
}

// How many pixels of the tile (x, y) the map isn't drawn in (transparent) inside the pixel window ($iWindow: px0,
// py0, px1, py1 of the zoom level), 0 when none. Seen in a small copy of the tile: 16 x 16 cells, each the average of
// 16 x 16 pixels of the tile (a single transparent pixel isn't seen, it is white in the PDF), a half transparent cell
// is half. A missing tile ($iTile false) is all holes.
function mapExportTileHolePixels($iTile, $iX, $iY, $iWindow)
{
  list($wx0, $wy0, $wx1, $wy1) = $iWindow;
  // The pixels of a square (its upper left corner and size in pixels of the zoom level) in the window
  $inside = function ($iLeft, $iTop, $iSize) use ($wx0, $wy0, $wx1, $wy1) {
    return max(0, min($wx1, $iLeft + $iSize) - max($wx0, $iLeft)) * max(0, min($wy1, $iTop + $iSize) - max($wy0, $iTop));
  };
  if ($iTile === false)
  {
    return $inside($iX * 256, $iY * 256, 256);
  }
  $small = imagecreatetruecolor(16, 16);
  imagealphablending($small, false);
  imagecopyresampled($small, $iTile, 0, 0, 0, 0, 16, 16, imagesx($iTile), imagesy($iTile));
  $pixels = 0;
  for ($y = 0; $y < 16; $y++)
  {
    for ($x = 0; $x < 16; $x++)
    {
      $alpha = (imagecolorat($small, $x, $y) >> 24) & 0x7F;
      if ($alpha > 0)
      {
        $pixels += $alpha / 127 * $inside($iX * 256 + $x * 16, $iY * 256 + $y * 16, 16);
      }
    }
  }
  mapExportImageDestroy($small);
  return $pixels;
}

// A piece of a course image resampled to the pixels of the zoom level. Where the piece is (x, y in pixels of the zoom
// level) is rounded from its mercator position, the same in every strip, so the course fits exactly over the strips
// and the pieces fit exactly to each other. The last pieces are kept, a piece is often in several strips.
function mapExportResampledCourse($iSource, $iZoom)
{
  static $cache = array();
  $key = $iSource['key'] . '@' . $iZoom;
  if (isset($cache[$key]))
  {
    // The latest used last
    $piece = $cache[$key];
    unset($cache[$key]);
    $cache[$key] = $piece;
    return $piece;
  }
  $resolution = mapExportResolution($iZoom);
  $x0 = (int) round(($iSource['left'] + MAP_EXPORT_HALF_WORLD) / $resolution);
  $x1 = (int) round(($iSource['left'] + $iSource['width'] * $iSource['pixelSize'] + MAP_EXPORT_HALF_WORLD) / $resolution);
  $y0 = (int) round((MAP_EXPORT_HALF_WORLD - $iSource['top']) / $resolution);
  $y1 = (int) round((MAP_EXPORT_HALF_WORLD - ($iSource['top'] - $iSource['height'] * $iSource['pixelSize'])) / $resolution);
  $image = isset($iSource['image']) ? $iSource['image'] : call_user_func($iSource['load']);
  $resampled = null;
  if ($image !== false && !is_null($image) && $x1 > $x0 && $y1 > $y0)
  {
    $resampled = imagecreatetruecolor($x1 - $x0, $y1 - $y0);
    imagealphablending($resampled, false);
    imagefill($resampled, 0, 0, imagecolorallocatealpha($resampled, 255, 255, 255, 127));
    imagecopyresampled($resampled, $image, 0, 0, 0, 0, $x1 - $x0, $y1 - $y0, imagesx($image), imagesy($image));
    if (!isset($iSource['image']))
    {
      mapExportImageDestroy($image);
    }
  }
  $piece = array('x' => $x0, 'y' => $y0, 'image' => $resampled);
  $cache[$key] = $piece;
  while (count($cache) > 8)
  {
    $old = array_shift($cache);
    if (!is_null($old['image']))
    {
      mapExportImageDestroy($old['image']);
    }
  }
  return $piece;
}

// Lays the course on the image, that has the pixels from ($iPx0, $iPy0) of the zoom level. $iSources is a function
// (left, top, right, bottom in mercator) that gives the pieces there: array('key', 'left', 'top', 'pixelSize',
// 'width', 'height', and 'image' (GD) or 'load' (a function that gives it)).
function mapExportCompositeCourse($iImage, $iZoom, $iPx0, $iPy0, $iSources)
{
  $resolution = mapExportResolution($iZoom);
  $width = imagesx($iImage);
  $height = imagesy($iImage);
  $left = $iPx0 * $resolution - MAP_EXPORT_HALF_WORLD;
  $top = MAP_EXPORT_HALF_WORLD - $iPy0 * $resolution;
  foreach (call_user_func($iSources, $left, $top, $left + $width * $resolution, $top - $height * $resolution) as $source)
  {
    $piece = mapExportResampledCourse($source, $iZoom);
    if (is_null($piece['image']))
    {
      continue;
    }
    $x0 = max($iPx0, $piece['x']);
    $y0 = max($iPy0, $piece['y']);
    $x1 = min($iPx0 + $width, $piece['x'] + imagesx($piece['image']));
    $y1 = min($iPy0 + $height, $piece['y'] + imagesy($piece['image']));
    if ($x1 > $x0 && $y1 > $y0)
    {
      // Multiplied, the black of the map is seen through the purple
      imagelayereffect($iImage, defined('IMG_EFFECT_MULTIPLY') ? IMG_EFFECT_MULTIPLY : IMG_EFFECT_ALPHABLEND);
      imagecopy($iImage, $piece['image'], $x0 - $iPx0, $y0 - $iPy0, $x0 - $piece['x'], $y0 - $piece['y'], $x1 - $x0, $y1 - $y0);
      imagelayereffect($iImage, IMG_EFFECT_ALPHABLEND);
    }
  }
}

// The pixel window of the zoom level that covers the page
function mapExportPixelWindow($iPage, $iZoom)
{
  $resolution = mapExportResolution($iZoom);
  return array(
    intval(floor(($iPage['left'] + MAP_EXPORT_HALF_WORLD) / $resolution)),
    intval(floor((MAP_EXPORT_HALF_WORLD - $iPage['top']) / $resolution)),
    intval(ceil(($iPage['right'] + MAP_EXPORT_HALF_WORLD) / $resolution)),
    intval(ceil((MAP_EXPORT_HALF_WORLD - $iPage['bottom']) / $resolution))
  );
}

// ##########################################################
// # OpenStreetMap where the orienteering map isn't drawn     #
// ##########################################################

// The tiles of OpenStreetMap (cMAP_EXPORT_OSM_URL, '' = the buyer can't choose it). The tile usage policy of
// tile.openstreetmap.org: a User-Agent that tells who uses the tiles (cMAP_EXPORT_OSM_USER_AGENT), the tiles saved
// (cMAP_EXPORT_OSM_CACHE_DAYS, at least 7) and "© OpenStreetMap contributors" on the map.
function mapExportOsmUrl()
{
  $url = mapExportSetting('cMAP_EXPORT_OSM_URL', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  return is_string($url) ? $url : '';
}

function mapExportOsmEnabled()
{
  return mapExportOsmUrl() != '' && (function_exists('curl_init') || ini_get('allow_url_fopen'));
}

// The zoom level of OpenStreetMap: about cMAP_EXPORT_OSM_DPI (200) on the paper, the text of OpenStreetMap is then
// about as large as on a screen. At most cMAP_EXPORT_OSM_MAX_ZOOM (19) and the zoom level of the orienteering map.
function mapExportOsmZoom($iScale, $iLat, $iMaxZoom)
{
  $target = max(50, floatval(mapExportSetting('cMAP_EXPORT_OSM_DPI', 200)));
  $best = max(0, intval($iMaxZoom));
  $bestDifference = null;
  for ($zoom = min(intval(mapExportSetting('cMAP_EXPORT_OSM_MAX_ZOOM', 19)), intval($iMaxZoom)); $zoom >= 0; $zoom--)
  {
    $difference = abs(log(mapExportDpi($zoom, $iScale, $iLat) / $target));
    if (is_null($bestDifference) || $difference < $bestDifference)
    {
      $best = $zoom;
      $bestDifference = $difference;
    }
  }
  return $best;
}

// What is drawn of OpenStreetMap on a page: the zoom level, the latitude (for the area on the ground), if it is drawn
// (at least MAP_EXPORT_OSM_MIN_AREA of it is seen, then the page gets "© OpenStreetMap contributors"), how much of it
// is seen (m²), and the tiles that couldn't be had with the reason of the last one
function mapExportOsmState($iScale, $iLat, $iMaxZoom)
{
  return (object) array('zoom' => mapExportOsmZoom($iScale, $iLat, $iMaxZoom), 'lat' => $iLat, 'used' => false, 'area' => 0,
                        'failed' => 0, 'error' => '');
}

// The file at the address, false when it can't be had ($oError tells why)
function mapExportDownload($iUrl, &$oError)
{
  $agent = mapExportSetting('cMAP_EXPORT_OSM_USER_AGENT', '');
  if (!is_string($agent) || $agent == '')
  {
    $agent = 'sportclub map export (' . (isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : 'unknown') . ')';
  }
  $oError = '';
  if (function_exists('curl_init'))
  {
    $curl = curl_init($iUrl);
    curl_setopt_array($curl, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_CONNECTTIMEOUT => 5,
                                   CURLOPT_TIMEOUT => 15, CURLOPT_USERAGENT => $agent));
    $data = curl_exec($curl);
    $status = intval(curl_getinfo($curl, CURLINFO_HTTP_CODE));
    if ($data === false)
    {
      $oError = curl_error($curl);
    }
    elseif ($status != 200)
    {
      $oError = 'HTTP ' . $status;
      $data = false;
    }
    // curl_close does nothing since PHP 8 and is deprecated in PHP 8.5
    if (PHP_VERSION_ID < 80000)
    {
      curl_close($curl);
    }
    return $data;
  }
  $context = stream_context_create(array('http' => array('timeout' => 15, 'user_agent' => $agent)));
  $data = @file_get_contents($iUrl, false, $context);
  if ($data === false)
  {
    $last = error_get_last();
    $oError = is_array($last) && isset($last['message']) ? $last['message'] : 'unknown error';
  }
  return $data;
}

// An OpenStreetMap tile as a GD image, from the cache (made again after cMAP_EXPORT_OSM_CACHE_DAYS) or downloaded and
// saved. False when it can't be had, then $iState tells it (an older saved tile is used when the download fails).
function mapExportOsmTile($iZoom, $iX, $iY, $iState)
{
  $count = 1 << $iZoom;
  if ($iX < 0 || $iY < 0 || $iX >= $count || $iY >= $count)
  {
    return false;
  }
  $dir = mapExportCacheDir() . '/osm/' . intval($iZoom) . '/' . intval($iX);
  $file = $dir . '/' . intval($iY) . '.png';
  $maxAge = 86400 * max(7, intval(mapExportSetting('cMAP_EXPORT_OSM_CACHE_DAYS', 30)));
  if (!is_file($file) || filemtime($file) < time() - $maxAge)
  {
    $url = str_replace(array('{z}', '{x}', '{y}'), array($iZoom, $iX, $iY), mapExportOsmUrl());
    $data = mapExportDownload($url, $error);
    // An empty string is an error (ValueError) in PHP 8
    $image = $data === false || $data === '' ? false : @imagecreatefromstring($data);
    if ($image !== false)
    {
      if (is_dir($dir) || @mkdir($dir, 0700, true))
      {
        $temp = $file . '.' . getmypid() . '.tmp';
        if (@file_put_contents($temp, $data) !== false)
        {
          @rename($temp, $file);
        }
      }
      return $image;
    }
    if (!is_file($file))
    {
      $iState->failed++;
      $iState->error = parse_url($url, PHP_URL_HOST) . ': ' . ($data === false ? $error : 'not an image');
      return false;
    }
  }
  $saved = @file_get_contents($file);
  $image = $saved === false || $saved === '' ? false : @imagecreatefromstring($saved);
  if ($image === false)
  {
    $iState->failed++;
    $iState->error = 'the saved tile ' . $file . ' is not an image';
  }
  return $image;
}

// The OpenStreetMap tiles over the holes ("x,y" of the tiles of the zoom level => the pixels of the holes, see
// mapExportRasterWindow) as one image at the zoom level of OpenStreetMap, inside the pixel window of the zoom level:
// array('image', 'left', 'top', 'resolution') in mercator. Null when less than MAP_EXPORT_OSM_MIN_AREA of it would be
// seen (then nothing is downloaded) or could be had. Where no tile is needed it is white (the map is there).
function mapExportOsmMosaic($iZoom, $iHoles, $iPx0, $iPy0, $iPx1, $iPy1, $iState)
{
  $osmZoom = min($iState->zoom, $iZoom);
  $shift = $iZoom - $osmZoom;
  $x0 = $iPx0 >> ($shift + 8);
  $y0 = $iPy0 >> ($shift + 8);
  $x1 = ($iPx1 - 1) >> ($shift + 8);
  $y1 = ($iPy1 - 1) >> ($shift + 8);
  // "x,y" => array(x, y, the pixels of the holes under the tile)
  $needed = array();
  foreach ($iHoles as $key => $pixels)
  {
    list($x, $y) = array_map('intval', explode(',', $key));
    $x >>= $shift;
    $y >>= $shift;
    if ($x >= $x0 && $x <= $x1 && $y >= $y0 && $y <= $y1)
    {
      $osmKey = $x . ',' . $y;
      if (!isset($needed[$osmKey]))
      {
        $needed[$osmKey] = array($x, $y, 0);
      }
      $needed[$osmKey][2] += $pixels;
    }
  }
  // m² on the ground of a pixel of the zoom level
  $pixelArea = pow(mapExportResolution($iZoom) * cos(deg2rad($iState->lat)), 2);
  if (count($needed) == 0 || array_sum(array_column($needed, 2)) * $pixelArea < MAP_EXPORT_OSM_MIN_AREA)
  {
    return null;
  }
  $minX = min(array_column($needed, 0));
  $minY = min(array_column($needed, 1));
  $maxX = max(array_column($needed, 0));
  $maxY = max(array_column($needed, 1));
  $image = imagecreatetruecolor(($maxX - $minX + 1) * 256, ($maxY - $minY + 1) * 256);
  imagefill($image, 0, 0, imagecolorallocate($image, 255, 255, 255));
  imagealphablending($image, true);
  // The pixels of the holes under the tiles that could be had
  $drawn = 0;
  foreach ($needed as $tile)
  {
    $osm = mapExportOsmTile($osmZoom, $tile[0], $tile[1], $iState);
    if ($osm === false)
    {
      continue;
    }
    imagecopy($image, $osm, ($tile[0] - $minX) * 256, ($tile[1] - $minY) * 256, 0, 0, min(256, imagesx($osm)), min(256, imagesy($osm)));
    mapExportImageDestroy($osm);
    $drawn += $tile[2];
  }
  if ($drawn * $pixelArea < MAP_EXPORT_OSM_MIN_AREA)
  {
    mapExportImageDestroy($image);
    return null;
  }
  $iState->used = true;
  $iState->area += $drawn * $pixelArea;
  $resolution = mapExportResolution($osmZoom);
  return array('image' => $image, 'left' => $minX * 256 * $resolution - MAP_EXPORT_HALF_WORLD,
               'top' => MAP_EXPORT_HALF_WORLD - $minY * 256 * $resolution, 'resolution' => $resolution);
}

// Copies the image to (x, y) of the destination, the part outside it is left out
function mapExportCopyClipped($iDestination, $iSource, $iX, $iY)
{
  $srcX = max(0, -$iX);
  $srcY = max(0, -$iY);
  $width = min(imagesx($iSource) - $srcX, imagesx($iDestination) - max(0, $iX));
  $height = min(imagesy($iSource) - $srcY, imagesy($iDestination) - max(0, $iY));
  if ($width > 0 && $height > 0)
  {
    imagecopy($iDestination, $iSource, max(0, $iX), max(0, $iY), $srcX, $srcY, $width, $height);
  }
}

// The text for the buyer when some of OpenStreetMap couldn't be had, null when all could
function mapExportOsmWarning($iState)
{
  if (is_null($iState) || $iState->failed == 0)
  {
    return null;
  }
  return 'Kunde inte hämta ' . $iState->failed . ($iState->failed == 1 ? ' ruta' : ' rutor') . ' av OpenStreetMap (' . $iState->error .
         '). De delarna av sidan blir vita i stället, försök igen om en stund.';
}

// ##########################################################
// # The vector maps                                          #
// ##########################################################

// The vector maps (cMAP_EXPORT_VECTORS, made from the OCAD maps by the skill ocad_to_svg, svg_to_tiles.py): the tiles
// of one zoom level (cMAP_EXPORT_VECTOR_ZOOM, 15: about 1 x 1 km) next to the PNG tiles, {z}/{x}/{y}.mxv, readable
// only by the server (0600). A tile is zlib compressed: a line of JSON (full, cover, patterns) and the PDF operators
// of the map in the tile in metres from its upper left corner (y down). They are used instead of the PNG tiles from
// the zoom level cMAP_EXPORT_VECTOR_MIN_ZOOM (the high quality: 18, or 17 for 1:15 000), sharp at any size and smaller.
// The PNG tiles are still drawn where there is no vector map (other maps), clipped away under the vector maps.
function mapExportVectorTemplate($iLayerId)
{
  $vectors = mapExportSetting('cMAP_EXPORT_VECTORS', array());
  return is_array($vectors) && isset($vectors[$iLayerId]) ? $vectors[$iLayerId] : '';
}

function mapExportUseVectors($iLayerId, $iZoom)
{
  return mapExportVectorTemplate($iLayerId) != '' && $iZoom >= intval(mapExportSetting('cMAP_EXPORT_VECTOR_MIN_ZOOM', 17));
}

function mapExportVectorZoom()
{
  return intval(mapExportSetting('cMAP_EXPORT_VECTOR_ZOOM', 15));
}

function mapExportVectorFile($iLayerId, $iX, $iY)
{
  return str_replace(array('{z}', '{x}', '{y}'), array(mapExportVectorZoom(), $iX, $iY), mapExportVectorTemplate($iLayerId));
}

// The tiles of the vector maps for the web, which estimates the size of a PDF page and how much of it is vector
// graphics from them: array of array(x, y, kB, the covered cells 0-64, the covered percent 0-100), from index.json next to the zoom level (svg_to_tiles.py writes it).
// Null when there is no index (the web then estimates the PNG tiles everywhere).
function mapExportVectorIndex($iLayerId)
{
  $template = mapExportVectorTemplate($iLayerId);
  $at = strpos($template, '{z}');
  if ($at === false)
  {
    return null;
  }
  $file = substr($template, 0, $at) . 'index.json';
  $text = is_file($file) ? @file_get_contents($file) : false;
  $index = $text === false ? null : json_decode($text, true);
  if (!is_array($index) || !isset($index['zoom']) || intval($index['zoom']) != mapExportVectorZoom() ||
      !isset($index['files']) || !is_array($index['files']))
  {
    return null;
  }
  $files = array();
  foreach ($index['files'] as $tile)
  {
    if (is_array($tile) && count($tile) >= 4)
    {
      // An older index has no percent, then the covered cells
      $percent = count($tile) >= 5 ? intval($tile[4]) : intval(round(100 * intval($tile[3]) / 64));
      $files[] = array(intval($tile[0]), intval($tile[1]), intval($tile[2]), intval($tile[3]), $percent);
    }
  }
  return $files;
}

// The vector tiles (x, y) over the rectangle in mercator
function mapExportVectorTileRange($iLeft, $iTop, $iRight, $iBottom)
{
  $size = 2 * MAP_EXPORT_HALF_WORLD / pow(2, mapExportVectorZoom());
  return array(intval(floor(($iLeft + MAP_EXPORT_HALF_WORLD) / $size)), intval(floor((MAP_EXPORT_HALF_WORLD - $iTop) / $size)),
               intval(floor(($iRight + MAP_EXPORT_HALF_WORLD) / $size)), intval(floor((MAP_EXPORT_HALF_WORLD - $iBottom) / $size)), $size);
}

// Is there a vector tile over the PNG tile (x, y) of the zoom level (for the coverage of a page)
function mapExportHasVectorTile($iLayerId, $iZoom, $iX, $iY)
{
  static $found = array();
  $shift = $iZoom - mapExportVectorZoom();
  $x = $shift >= 0 ? $iX >> $shift : $iX << -$shift;
  $y = $shift >= 0 ? $iY >> $shift : $iY << -$shift;
  $key = $iLayerId . '/' . $x . '/' . $y;
  if (!isset($found[$key]))
  {
    $found[$key] = is_file(mapExportVectorFile($iLayerId, $x, $y));
  }
  return $found[$key];
}

// The vector tiles of the page: array of array('x', 'y', 'head' (the JSON), 'operators'), and if they cover all of it
function mapExportLoadVectorTiles($iLayerId, $iPage)
{
  list($tx0, $ty0, $tx1, $ty1, $size) = mapExportVectorTileRange($iPage['left'], $iPage['top'], $iPage['right'], $iPage['bottom']);
  $tiles = array();
  $full = true;
  for ($ty = $ty0; $ty <= $ty1; $ty++)
  {
    for ($tx = $tx0; $tx <= $tx1; $tx++)
    {
      $file = mapExportVectorFile($iLayerId, $tx, $ty);
      $data = is_file($file) ? @file_get_contents($file) : false;
      $data = $data === false ? false : @gzuncompress($data);
      $newline = $data === false ? false : strpos($data, "\n");
      $head = $newline === false ? null : json_decode(substr($data, 0, $newline), true);
      if (!is_array($head))
      {
        $full = false;
        continue;
      }
      $full = $full && !empty($head['full']);
      $tiles[] = array('x' => $tx, 'y' => $ty, 'size' => $size, 'head' => $head, 'operators' => substr($data, $newline + 1));
      unset($data);
    }
  }
  return array('tiles' => $tiles, 'full' => $full);
}

// The 8 x 8 cells of a vector tile that its cover holds completely (the PNG tiles 3 zoom levels down): 8 rows from
// the top, the highest bit of a row is the left cell. A tile without "cells" (older) only when it is full.
function mapExportVectorCells($iHead)
{
  if (!empty($iHead['full']))
  {
    return array_fill(0, 8, 255);
  }
  $rows = array_fill(0, 8, 0);
  if (isset($iHead['cells']) && is_string($iHead['cells']) && preg_match('/^[0-9a-f]{16}$/', $iHead['cells']))
  {
    for ($r = 0; $r < 8; $r++)
    {
      $rows[$r] = hexdec(substr($iHead['cells'], 2 * $r, 2));
    }
  }
  return $rows;
}

// Do the vector maps cover the PNG tile (x, y) completely ($iShift zoom levels under the vector tiles)
function mapExportVectorCovers($iCells, $iShift, $iX, $iY)
{
  if ($iShift < 0)
  {
    return false;
  }
  $key = ($iX >> $iShift) . ',' . ($iY >> $iShift);
  if (!isset($iCells[$key]))
  {
    return false;
  }
  $rows = $iCells[$key];
  if ($iShift >= 3)
  {
    $col = ($iX >> ($iShift - 3)) & 7;
    $row = ($iY >> ($iShift - 3)) & 7;
    return (($rows[$row] >> (7 - $col)) & 1) == 1;
  }
  // A larger PNG tile, all its cells
  $n = 1 << (3 - $iShift);
  $col0 = ($iX & ((1 << $iShift) - 1)) * $n;
  $row0 = ($iY & ((1 << $iShift) - 1)) * $n;
  for ($row = $row0; $row < $row0 + $n; $row++)
  {
    for ($col = $col0; $col < $col0 + $n; $col++)
    {
      if ((($rows[$row] >> (7 - $col)) & 1) == 0)
      {
        return false;
      }
    }
  }
  return true;
}

// The matrix from the metres of a vector tile (x right, y down from its upper left corner) to mm on the page
function mapExportVectorTileMatrix($iLayout, $iPage, $iMetersPerMm, $iTile)
{
  $left = $iTile['x'] * $iTile['size'] - MAP_EXPORT_HALF_WORLD;
  $top = MAP_EXPORT_HALF_WORLD - $iTile['y'] * $iTile['size'];
  return array(1 / $iMetersPerMm, 0, 0, 1 / $iMetersPerMm,
               $iLayout['mapX'] + ($left - $iPage['left']) / $iMetersPerMm, $iLayout['mapY'] + ($iPage['top'] - $top) / $iMetersPerMm);
}

// The clip path (mm on the page) of where the PNG tiles are drawn: the map without the cover of the vector tiles (even-odd)
function mapExportVectorRasterClip($iLayout, $iPage, $iMetersPerMm, $iVectors)
{
  $n = 'mapExportNumber';
  // A rectangle around the map, the covers are holes in it
  $path = sprintf("%s %s %s %s re\n", $n($iLayout['mapX'] - 10), $n($iLayout['mapY'] - 10), $n($iLayout['mapWidth'] + 20), $n($iLayout['mapHeight'] + 20));
  foreach ($iVectors['tiles'] as $tile)
  {
    $m = mapExportVectorTileMatrix($iLayout, $iPage, $iMetersPerMm, $tile);
    if (!empty($tile['head']['full']))
    {
      $rings = array(array(0, 0, $tile['size'], 0, $tile['size'], $tile['size'], 0, $tile['size']));
    }
    else
    {
      $rings = isset($tile['head']['cover']) && is_array($tile['head']['cover']) ? $tile['head']['cover'] : array();
    }
    foreach ($rings as $ring)
    {
      for ($i = 0; $i + 1 < count($ring); $i += 2)
      {
        $path .= $n($m[0] * $ring[$i] + $m[4]) . ' ' . $n($m[3] * $ring[$i + 1] + $m[5]) . ($i == 0 ? " m\n" : " l\n");
      }
      $path .= "h\n";
    }
  }
  return $path . "W* n\n";
}

// A course at this scale is a sprint (ISSprOM: 1:4000 and 1:3000), else a forest course (ISOM): the colours of the map
// over the lower purple of the course and the place of the white for the course overprint differ
function mapExportIsSprint($iScale)
{
  return intval($iScale) > 0 && intval($iScale) < 5000;
}

// The operators of a vector tile that marks its colours (svg_to_tiles.py: "%@L:<flags>" on a line where a colour of a
// map begins, "%@E" where the map ends; flags bit 1: the colour is over the lower purple of a forest course, 2: of a
// sprint course) split in what is under the lower purple and what is over it: array(under, over). Both have all that is
// outside the colours (the clip of each map), so the q and Q stay in pairs.
function mapExportSplitOverprint($iOperators, $iSprint)
{
  $bit = $iSprint ? 2 : 1;
  $pieces = preg_split('/^%@(L:\d+|E)\r?$/m', $iOperators, -1, PREG_SPLIT_DELIM_CAPTURE);
  if ($pieces === false || count($pieces) < 3)
  {
    return array($iOperators, '');
  }
  $under = array($pieces[0]);
  $over = array($pieces[0]);
  for ($i = 1; $i + 1 < count($pieces); $i += 2)
  {
    if ($pieces[$i] == 'E')
    {
      $under[] = $pieces[$i + 1];
      $over[] = $pieces[$i + 1];
    }
    elseif ((intval(substr($pieces[$i], 2)) & $bit) != 0)
    {
      $over[] = $pieces[$i + 1];
    }
    else
    {
      $under[] = $pieces[$i + 1];
    }
  }
  return array(implode("\n", $under), implode("\n", $over));
}

// How far (Mercator metres) a line or an area can reach outside the points of its path: half the widest line of a map
// (a double line of 2 mm at 1:15 000 is 15 m on the ground, at 57° N 28 Mercator metres), with a margin
define('MAP_EXPORT_CULL_PAD_M', 40);

// Is the point inside the polygon (array of array(x, y), even-odd)
function mapExportPointInPolygon($iX, $iY, $iPolygon)
{
  $inside = false;
  $count = count($iPolygon);
  for ($i = 0, $j = $count - 1; $i < $count; $j = $i++)
  {
    list($xi, $yi) = $iPolygon[$i];
    list($xj, $yj) = $iPolygon[$j];
    if (($yi > $iY) != ($yj > $iY) && $iX < ($xj - $xi) * ($iY - $yi) / ($yj - $yi) + $xi)
    {
      $inside = !$inside;
    }
  }
  return $inside;
}

// Does the segment touch the rectangle (x0, y0, x1, y1) (Liang-Barsky)
function mapExportSegmentHitsRect($iAx, $iAy, $iBx, $iBy, $iRect)
{
  $t0 = 0;
  $t1 = 1;
  $dx = $iBx - $iAx;
  $dy = $iBy - $iAy;
  foreach (array(array(-$dx, $iAx - $iRect[0]), array($dx, $iRect[2] - $iAx), array(-$dy, $iAy - $iRect[1]), array($dy, $iRect[3] - $iAy)) as $pq)
  {
    list($p, $q) = $pq;
    if ($p == 0)
    {
      if ($q < 0)
      {
        return false;
      }
      continue;
    }
    $t = $q / $p;
    if ($p < 0)
    {
      $t0 = max($t0, $t);
    }
    else
    {
      $t1 = min($t1, $t);
    }
    if ($t0 > $t1)
    {
      return false;
    }
  }
  return true;
}

// Is the rectangle (x0, y0, x1, y1) completely inside the polygon: its corners are inside and no edge of the polygon
// touches it
function mapExportRectInPolygon($iRect, $iPolygon)
{
  foreach (array(array(0, 1), array(2, 1), array(2, 3), array(0, 3)) as $corner)
  {
    if (!mapExportPointInPolygon($iRect[$corner[0]], $iRect[$corner[1]], $iPolygon))
    {
      return false;
    }
  }
  $count = count($iPolygon);
  for ($i = 0, $j = $count - 1; $i < $count; $j = $i++)
  {
    if (mapExportSegmentHitsRect($iPolygon[$j][0], $iPolygon[$j][1], $iPolygon[$i][0], $iPolygon[$i][1], $iRect))
    {
      return false;
    }
  }
  return true;
}

// The operators of a vector tile (svg_to_tiles.py: one operator a line) without what isn't seen: a path whose points
// (with MAP_EXPORT_CULL_PAD_M around them) are outside all of $iRects (the maps of the pages, x0, y0, x1, y1 in the
// metres of the tile) or completely inside a white area ($iWhite, polygons in the metres of the tile) isn't drawn.
// An area (f*: an object with its holes) is kept or left out as one, the subpaths of a batch of lines (S) or dots (f)
// one by one, a clip (W n, W* n) is always kept. The colours, states and markers are kept.
function mapExportCullOperators($iOperators, $iRects, $iWhite)
{
  $pad = MAP_EXPORT_CULL_PAD_M;
  $seen = function ($iBox) use ($iRects, $iWhite, $pad) {
    if (is_null($iBox))
    {
      return true;
    }
    $box = array($iBox[0] - $pad, $iBox[1] - $pad, $iBox[2] + $pad, $iBox[3] + $pad);
    $onPage = false;
    foreach ($iRects as $rect)
    {
      if (!($box[2] < $rect[0] || $box[0] > $rect[2] || $box[3] < $rect[1] || $box[1] > $rect[3]))
      {
        $onPage = true;
        break;
      }
    }
    if (!$onPage)
    {
      return false;
    }
    foreach ($iWhite as $polygon)
    {
      if (mapExportRectInPolygon($box, $polygon))
      {
        return false;
      }
    }
    return true;
  };
  $out = array();
  // The subpaths of the path being built: array('lines' => ..., 'box' => x0, y0, x1, y1 of its points, null = keep)
  $path = array();
  $sub = null;
  foreach (explode("\n", $iOperators) as $line)
  {
    if ($line === '')
    {
      continue;
    }
    $at = strrpos($line, ' ');
    $op = $at === false ? $line : substr($line, $at + 1);
    if ($op === 'm' || $op === 'l' || $op === 'c')
    {
      $values = explode(' ', $line);
      if ($op === 'm' || is_null($sub))
      {
        if (!is_null($sub))
        {
          $path[] = $sub;
        }
        $sub = array('lines' => array(), 'box' => array(INF, INF, -INF, -INF));
      }
      $sub['lines'][] = $line;
      list($bx0, $by0, $bx1, $by1) = $sub['box'];
      for ($i = 0; $i + 2 < count($values); $i += 2)
      {
        $x = floatval($values[$i]);
        $y = floatval($values[$i + 1]);
        $bx0 = min($bx0, $x);
        $by0 = min($by0, $y);
        $bx1 = max($bx1, $x);
        $by1 = max($by1, $y);
      }
      $sub['box'] = array($bx0, $by0, $bx1, $by1);
      continue;
    }
    if ($op === 'h' && !is_null($sub))
    {
      $sub['lines'][] = $line;
      continue;
    }
    if ($op === 're')
    {
      if (!is_null($sub))
      {
        $path[] = $sub;
      }
      $path[] = array('lines' => array($line), 'box' => null);
      $sub = null;
      continue;
    }
    $paint = in_array($line, array('f', 'f*', 'S', 's', 'B', 'B*', 'b', 'b*'), true);
    $clip = $op === 'n';
    if (!$paint && !$clip)
    {
      // A colour, a state, q, Q or a marker
      if (!is_null($sub))
      {
        $path[] = $sub;
        $sub = null;
      }
      foreach ($path as $kept)
      {
        $out[] = implode("\n", $kept['lines']);
      }
      $path = array();
      $out[] = $line;
      continue;
    }
    if (!is_null($sub))
    {
      $path[] = $sub;
      $sub = null;
    }
    $kept = array();
    if ($clip)
    {
      $kept = $path;
    }
    elseif ($line === 'f*')
    {
      // One object with its holes
      $box = null;
      foreach ($path as $part)
      {
        if (is_null($part['box']))
        {
          $box = null;
          break;
        }
        $box = is_null($box) ? $part['box']
          : array(min($box[0], $part['box'][0]), min($box[1], $part['box'][1]), max($box[2], $part['box'][2]), max($box[3], $part['box'][3]));
      }
      $kept = $seen($box) ? $path : array();
    }
    else
    {
      foreach ($path as $part)
      {
        if ($seen($part['box']))
        {
          $kept[] = $part;
        }
      }
    }
    foreach ($kept as $part)
    {
      $out[] = implode("\n", $part['lines']);
    }
    if (count($kept) > 0 || $clip)
    {
      $out[] = $line;
    }
    $path = array();
  }
  foreach ($path as $kept)
  {
    $out[] = implode("\n", $kept['lines']);
  }
  if (!is_null($sub))
  {
    $out[] = implode("\n", $sub['lines']);
  }
  return implode("\n", $out);
}

// The PDF operators (mm on the page) that clip away the white areas of the course (polygons in mm, see
// mapExportCourseWhitePolygons) from what is drawn after them, '' when there are none: one clip for each, so they can
// overlap. In the PDF the map isn't drawn there (nothing is under a white area), in the preview the white is drawn.
function mapExportWhiteClip($iLayout, $iWhite)
{
  $n = 'mapExportNumber';
  $clip = '';
  foreach ($iWhite as $polygon)
  {
    $clip .= sprintf("%s %s %s %s re\n", $n(-10), $n(-10), $n($iLayout['pageWidth'] + 20), $n($iLayout['pageHeight'] + 20));
    foreach ($polygon as $i => $point)
    {
      $clip .= $n($point[0]) . ' ' . $n($point[1]) . ($i == 0 ? " m\n" : " l\n");
    }
    $clip .= "h\nW* n\n";
  }
  return $clip;
}

// The holes the admin cut in the frame of the page (frameCuts of the page for the frame of the layout, see
// mapExportPageSvg): polygons in mm on the page, each turned as a rectangle (re) is, so the map and the holes together
// are one clip with the nonzero rule (where they overlap it stays inside). Empty when there are none.
function mapExportFrameHoles($iLayout, $iPage)
{
  $frameId = isset($iLayout['frame']) ? $iLayout['frame'] : '';
  if (!isset($iPage['frameCuts'][$frameId]) || !is_array($iPage['frameCuts'][$frameId]))
  {
    return array();
  }
  $holes = array();
  foreach ($iPage['frameCuts'][$frameId] as $polygon)
  {
    $points = array();
    foreach ((array) $polygon as $point)
    {
      $point = (array) $point;
      if (isset($point[0], $point[1]))
      {
        $points[] = array(floatval($point[0]), floatval($point[1]));
      }
    }
    $count = count($points);
    if ($count < 3)
    {
      continue;
    }
    // Twice the area, positive when turned as x right, y down, as a rectangle (re)
    $area = 0;
    for ($i = 0; $i < $count; $i++)
    {
      $next = $points[($i + 1) % $count];
      $area += $points[$i][0] * $next[1] - $next[0] * $points[$i][1];
    }
    $holes[] = $area < 0 ? array_reverse($points) : $points;
  }
  return $holes;
}

// Where the map is drawn on the page: the map rectangle and the holes in the frame (in the admin the map is seen
// through them, so in the PDF too). Returns array(layout, page): with holes the layout has the rectangle around the
// map and the holes (inside the paper) as its map rectangle, the map rectangle and the holes in 'mapArea' (see
// mapExportMapClip), and the page (Google Mercator) is as far. Without holes the same layout and page.
function mapExportMapArea($iLayout, $iPage, $iMetersPerMm)
{
  $holes = mapExportFrameHoles($iLayout, $iPage);
  if (count($holes) == 0)
  {
    return array($iLayout, $iPage);
  }
  $x0 = $iLayout['mapX'];
  $y0 = $iLayout['mapY'];
  $x1 = $x0 + $iLayout['mapWidth'];
  $y1 = $y0 + $iLayout['mapHeight'];
  foreach ($holes as $hole)
  {
    foreach ($hole as $point)
    {
      $x0 = min($x0, $point[0]);
      $y0 = min($y0, $point[1]);
      $x1 = max($x1, $point[0]);
      $y1 = max($y1, $point[1]);
    }
  }
  $x0 = max(0, $x0);
  $y0 = max(0, $y0);
  $x1 = min($iLayout['pageWidth'], $x1);
  $y1 = min($iLayout['pageHeight'], $y1);
  $layout = $iLayout;
  $layout['mapArea'] = array('rect' => array($iLayout['mapX'], $iLayout['mapY'], $iLayout['mapWidth'], $iLayout['mapHeight']),
                             'holes' => $holes);
  $layout['mapX'] = $x0;
  $layout['mapY'] = $y0;
  $layout['mapWidth'] = $x1 - $x0;
  $layout['mapHeight'] = $y1 - $y0;
  $page = $iPage;
  $page['left'] = $iPage['left'] - ($iLayout['mapX'] - $x0) * $iMetersPerMm;
  $page['top'] = $iPage['top'] + ($iLayout['mapY'] - $y0) * $iMetersPerMm;
  $page['right'] = $page['left'] + ($x1 - $x0) * $iMetersPerMm;
  $page['bottom'] = $page['top'] - ($y1 - $y0) * $iMetersPerMm;
  return array($layout, $page);
}

// The clip of the map (PDF operators, mm on the page, after q): the map rectangle of the layout, or of a layout of
// mapExportMapArea the map rectangle and the holes in the frame
function mapExportMapClip($iLayout)
{
  $n = 'mapExportNumber';
  if (!isset($iLayout['mapArea']))
  {
    return sprintf("%s %s %s %s re W n\n", $n($iLayout['mapX']), $n($iLayout['mapY']), $n($iLayout['mapWidth']), $n($iLayout['mapHeight']));
  }
  list($x, $y, $width, $height) = $iLayout['mapArea']['rect'];
  $clip = sprintf("%s %s %s %s re\n", $n($x), $n($y), $n($width), $n($height));
  foreach ($iLayout['mapArea']['holes'] as $hole)
  {
    foreach ($hole as $i => $point)
    {
      $clip .= $n($point[0]) . ' ' . $n($point[1]) . ($i == 0 ? " m\n" : " l\n");
    }
    $clip .= "h\n";
  }
  return $clip . "W n\n";
}

// What of the vector maps is drawn for the pages of an item (see mapExportDrawVectors): array('rects' => the maps of the
// pages in Google Mercator (left, bottom, right, top), 'white' => the white areas of the course in Google Mercator
// (polygons of array(x, y)), 'key' => the same for the same rects and white areas). The same for every page of the item, so
// the vector tiles they share are the same and are in the PDF once.
function mapExportVectorCull($iPages, $iWhite)
{
  $rects = array();
  foreach ($iPages as $page)
  {
    $rect = array(floatval($page['left']), floatval($page['bottom']), floatval($page['right']), floatval($page['top']));
    if (!in_array($rect, $rects))
    {
      $rects[] = $rect;
    }
  }
  return array('rects' => $rects, 'white' => $iWhite, 'key' => md5(json_encode(array($rects, $iWhite))));
}

// Draws the vector tiles on the page (inside the clip of the map), each clipped to its tile. Each tile is a Form XObject
// that is in the PDF once, also when several pages show it (the pages of a course, the maps of a relay): without what
// no page of the item shows and what is under the white areas ($iCull, see mapExportVectorCull and
// mapExportCullOperators), its patterns and opacities in its own resources, in the metres of the tile. The colours of
// the maps over the lower purple of the course (IOF, see mapExportSplitOverprint) aren't drawn but returned: the
// operators that draw them (their own form), to be drawn over the lower purple ('' when no tile marks its colours).
function mapExportDrawVectors($iPdfPage, $iLayout, $iPage, $iMetersPerMm, $iVectors, $iSprint, $iCull = null)
{
  if (is_null($iCull))
  {
    $iCull = mapExportVectorCull(array($iPage), array());
  }
  $over = '';
  $done = 0;
  mapExportReportProgress('map', 0, count($iVectors['tiles']));
  foreach ($iVectors['tiles'] as $tile)
  {
    $size = $tile['size'];
    $left = $tile['x'] * $size - MAP_EXPORT_HALF_WORLD;
    $top = MAP_EXPORT_HALF_WORLD - $tile['y'] * $size;
    // The placeholders: the patterns (pattern space -> mercator with y = -northing -> the metres of the tile) and the
    // opacities of the form
    $patterns = isset($tile['head']['patterns']) && is_array($tile['head']['patterns']) ? $tile['head']['patterns'] : array();
    $toTile = array(1, 0, 0, 1, -$left, $top);
    $formPatterns = array();
    $formStates = array();
    $operators = preg_replace_callback('/\/@([PG]):([^@]+)@/', function ($iMatch) use ($patterns, $toTile, &$formPatterns, &$formStates) {
      if ($iMatch[1] == 'G')
      {
        $opacity = mapExportNumber(max(0, min(1, floatval($iMatch[2]))));
        $name = 'GS' . str_replace('.', '_', $opacity);
        $formStates[$name] = '/Type /ExtGState /ca ' . $opacity . ' /CA ' . $opacity;
        return '/' . $name;
      }
      if (!isset($patterns[$iMatch[2]]))
      {
        return '/DeviceRGB';
      }
      $name = 'P' . substr(md5($iMatch[2]), 0, 12);
      if (!isset($formPatterns[$name]))
      {
        $pattern = $patterns[$iMatch[2]];
        $formPatterns[$name] = array(
          'dict' => sprintf('/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 %1$s %2$s] /XStep %1$s /YStep %2$s /Matrix [%3$s]',
                            mapExportPreciseNumber($pattern['w']), mapExportPreciseNumber($pattern['h']),
                            implode(' ', array_map('mapExportPreciseNumber', mapExportMatrixMultiply($pattern['m'], $toTile)))),
          'content' => $pattern['ops']
        );
      }
      return '/' . $name;
    }, $tile['operators']);
    $tileOver = '';
    if (!empty($tile['head']['overprint']))
    {
      list($operators, $tileOver) = mapExportSplitOverprint($operators, $iSprint);
    }
    // The maps of the pages and the white areas in the metres of the tile (x right, y down from its upper left corner)
    $rects = array();
    foreach ($iCull['rects'] as $rect)
    {
      $rects[] = array($rect[0] - $left, $top - $rect[3], $rect[2] - $left, $top - $rect[1]);
    }
    $white = array();
    foreach ($iCull['white'] as $polygon)
    {
      $white[] = array_map(function ($iPoint) use ($left, $top) {
        return array($iPoint[0] - $left, $top - $iPoint[1]);
      }, $polygon);
    }
    $m = mapExportVectorTileMatrix($iLayout, $iPage, $iMetersPerMm, $tile);
    $begin = sprintf("q %s cm 0 0 %s %s re W n\n", implode(' ', array_map('mapExportPreciseNumber', $m)),
                     mapExportPreciseNumber($size), mapExportPreciseNumber($size));
    $key = $tile['x'] . '/' . $tile['y'] . '/' . $iCull['key'] . '/' . (empty($tile['head']['overprint']) ? 'all' : ($iSprint ? 'sprint' : 'forest'));
    $bbox = array(0, 0, $size, $size);
    $operators = mapExportCullOperators($operators, $rects, $white);
    if (trim($operators) != '')
    {
      $name = $iPdfPage->form($key . '/under', $bbox, $operators, $formPatterns, $formStates);
      $iPdfPage->add($begin . '/' . $name . " Do\nQ\n");
    }
    if ($tileOver != '')
    {
      $tileOver = mapExportCullOperators($tileOver, $rects, $white);
      if (trim($tileOver) != '')
      {
        $name = $iPdfPage->form($key . '/over', $bbox, $tileOver, $formPatterns, $formStates);
        $over .= $begin . '/' . $name . " Do\nQ\n";
      }
    }
    unset($operators, $tileOver);
    mapExportReportProgress('map', ++$done, count($iVectors['tiles']));
  }
  return $over;
}

// The course PNG laid on the map as images (multiplied, as purple print over the map).
// Each piece is on white (white multiplied changes nothing), at its place and in its own resolution.
function mapExportDrawCourseImages($iPdfPage, $iLayout, $iPage, $iMetersPerMm, $iCourseImages)
{
  if (is_null($iCourseImages))
  {
    return;
  }
  $sources = call_user_func($iCourseImages, $iPage['left'], $iPage['top'], $iPage['right'], $iPage['bottom']);
  if (count($sources) == 0)
  {
    return;
  }
  $blend = $iPdfPage->extGState(1, 1, 'multiply');
  foreach ($sources as $source)
  {
    $image = isset($source['image']) ? $source['image'] : call_user_func($source['load']);
    if ($image === false || is_null($image))
    {
      continue;
    }
    $flat = imagecreatetruecolor(imagesx($image), imagesy($image));
    imagefill($flat, 0, 0, imagecolorallocate($flat, 255, 255, 255));
    imagealphablending($flat, true);
    imagecopy($flat, $image, 0, 0, 0, 0, imagesx($image), imagesy($image));
    if (!isset($source['image']))
    {
      mapExportImageDestroy($image);
    }
    $name = $iPdfPage->addGdImage($flat);
    mapExportImageDestroy($flat);
    $iPdfPage->add('q /' . $blend . " gs\n");
    $iPdfPage->drawImage($name, $iLayout['mapX'] + ($source['left'] - $iPage['left']) / $iMetersPerMm,
                         $iLayout['mapY'] + ($iPage['top'] - $source['top']) / $iMetersPerMm,
                         $source['width'] * $source['pixelSize'] / $iMetersPerMm, $source['height'] * $source['pixelSize'] / $iMetersPerMm);
    $iPdfPage->add("Q\n");
  }
}

// Draws the map of the page on the PDF page, clipped to the map (a layout of mapExportMapArea: also in the holes in
// the frame). In the high quality the vector maps are drawn where
// they are, and the PNG tiles only where they aren't (not read at all when the vector maps cover the page). With
// $iOsm (mapExportOsmState) OpenStreetMap is drawn where neither is. The course PNG is drawn over them (not in the
// pixels of the map).
// The colours of the vector maps that are printed over the lower purple of the course (IOF: black, and in a forest
// course the blue and brown line and point symbols, see mapExportSplitOverprint) aren't drawn but returned, to be drawn
// over the lower purple (mapExportPageSvg, data-pdf-insert="mapOver"): the operators, clipped to the map, '' when there
// are none. With the course PNG they are drawn at once, under it.
// Where there is a vector tile no PNG tile is drawn (the vector maps are the maps there, outside their cover the paper
// is white; with OpenStreetMap the PNG tiles are read there only for its holes). Nothing of the map is drawn under the
// white areas of the course ($iWhite, polygons in mm, mapExportCourseWhitePolygons): they clip it away. $iCull: what of
// the vector maps the pages of the item show (mapExportVectorCull), null = this page.
function mapExportDrawMap($iPdfPage, $iLayout, $iPage, $iMetersPerMm, $iLayerId, $iZoom, $iCourseImages, $iOsm = null, $iSprint = false,
                         $iWhite = array(), $iCull = null)
{
  $whiteClip = mapExportWhiteClip($iLayout, $iWhite);
  $vectors = mapExportUseVectors($iLayerId, $iZoom) ? mapExportLoadVectorTiles($iLayerId, $iPage) : null;
  if (is_null($vectors) || count($vectors['tiles']) == 0)
  {
    $vectors = null;
    mapExportDrawRaster($iPdfPage, $iLayout, $iPage, $iMetersPerMm, $iLayerId, $iZoom, null, $whiteClip == '' ? null : $whiteClip, null, $iOsm);
  }
  elseif (!$vectors['full'])
  {
    // The PNG tiles that the vector maps cover completely aren't read, the ones in a vector tile only for the holes
    // of OpenStreetMap
    $cells = array();
    foreach ($vectors['tiles'] as $tile)
    {
      $cells[$tile['x'] . ',' . $tile['y']] = mapExportVectorCells($tile['head']);
    }
    $shift = $iZoom - mapExportVectorZoom();
    $osm = !is_null($iOsm);
    $skip = function ($iX, $iY) use ($cells, $shift, $osm) {
      if (mapExportVectorCovers($cells, $shift, $iX, $iY))
      {
        return true;
      }
      if (isset($cells[($iX >> $shift) . ',' . ($iY >> $shift)]))
      {
        return $osm ? 'holes' : true;
      }
      return false;
    };
    list($tx0, $ty0, $tx1, $ty1) = mapExportVectorTileRange($iPage['left'], $iPage['top'], $iPage['right'], $iPage['bottom']);
    // Not at all when every vector tile of the page is there and there is no OpenStreetMap
    if ($osm || count($vectors['tiles']) < ($tx1 - $tx0 + 1) * ($ty1 - $ty0 + 1))
    {
      mapExportDrawRaster($iPdfPage, $iLayout, $iPage, $iMetersPerMm, $iLayerId, $iZoom, null,
                          mapExportVectorRasterClip($iLayout, $iPage, $iMetersPerMm, $vectors) . $whiteClip, $skip, $iOsm);
    }
  }
  $mapClip = 'q ' . mapExportMapClip($iLayout) . $whiteClip;
  $iPdfPage->add($mapClip);
  $over = '';
  if (!is_null($vectors))
  {
    $over = mapExportDrawVectors($iPdfPage, $iLayout, $iPage, $iMetersPerMm, $vectors, $iSprint, $iCull);
    if ($over != '' && !is_null($iCourseImages))
    {
      // The course PNG is multiplied over the whole map
      $iPdfPage->add($over);
      $over = '';
    }
    unset($vectors);
  }
  mapExportDrawCourseImages($iPdfPage, $iLayout, $iPage, $iMetersPerMm, $iCourseImages);
  $iPdfPage->add("Q\n");
  if ($over != '')
  {
    $over = $mapClip . $over . "Q\n";
  }
  return $over;
}

// Draws the PNG tiles of the page on the PDF page, clipped to the map (and to $iClip, PDF path operators with W n,
// when it isn't null, the tiles $iSkipTile tells are not read). It is made in strips of whole tile rows (a large map
// is never in memory) that are put together to one image, the tiles exactly at their pixels. Without zlib's
// deflate_init the strips are images of their own, each at its exact place and size with one row more under it (the
// same pixels as the first row of the next strip that is drawn over it), so no thin line is seen between them.
// With $iOsm (mapExportOsmState) the map is MAP_EXPORT_OSM_KEY where it isn't drawn, that colour is transparent in the
// PDF, and the OpenStreetMap tiles over the holes are drawn under it (put in before the strips when they are done).
function mapExportDrawRaster($iPdfPage, $iLayout, $iPage, $iMetersPerMm, $iLayerId, $iZoom, $iCourseImages, $iClip, $iSkipTile = null,
                             $iOsm = null)
{
  $resolution = mapExportResolution($iZoom);
  list($px0, $py0, $px1, $py1) = mapExportPixelWindow($iPage, $iZoom);
  $width = $px1 - $px0;
  $mmPerPixel = $resolution / $iMetersPerMm;
  // At most about 6 megapixels in memory (24 MB)
  $rowsPerStrip = max(1, intval(floor(floatval(mapExportSetting('cMAP_EXPORT_STRIP_PIXELS', 6000000)) / ($width * 256))));
  $iPdfPage->add('q ' . mapExportMapClip($iLayout));
  if (!is_null($iClip))
  {
    $iPdfPage->add($iClip);
  }
  $holes = is_null($iOsm) ? null : (object) array('cells' => array(), 'checked' => array(), 'window' => array($px0, $py0, $px1, $py1));
  $background = is_null($iOsm) ? 0xFFFFFF : MAP_EXPORT_OSM_KEY;
  $colorKey = is_null($iOsm) ? null : MAP_EXPORT_OSM_KEY;
  // Where OpenStreetMap goes, under the strips
  $osmAt = strlen($iPdfPage->content);
  $x = $iLayout['mapX'] + ($px0 * $resolution - MAP_EXPORT_HALF_WORLD - $iPage['left']) / $iMetersPerMm;
  $y = $iLayout['mapY'] + ($iPage['top'] - (MAP_EXPORT_HALF_WORLD - $py0 * $resolution)) / $iMetersPerMm;
  $strips = intval(ceil(($py1 - intval(floor($py0 / 256)) * 256) / ($rowsPerStrip * 256)));
  $done = 0;
  mapExportReportProgress('map', 0, $strips);
  if (MapExportPdfPage::canJoinStrips())
  {
    $iPdfPage->beginStripImage($width);
    for ($stripY0 = $py0; $stripY0 < $py1; $stripY0 = $stripY1)
    {
      $stripY1 = min($py1, (intval(floor($stripY0 / 256)) + $rowsPerStrip) * 256);
      $noCache = null;
      $strip = mapExportRasterWindow($iLayerId, $iZoom, $px0, $stripY0, $px1, $stripY1, $iCourseImages, $noCache, $iSkipTile, $background,
                                     $holes);
      $iPdfPage->addStrip($strip);
      mapExportImageDestroy($strip);
      mapExportReportProgress('map', ++$done, $strips);
    }
    $name = $iPdfPage->endStripImage($colorKey);
    $iPdfPage->drawImage($name, $x, $y, $width * $mmPerPixel, ($py1 - $py0) * $mmPerPixel);
    mapExportDrawOsmUnder($iPdfPage, $osmAt, $iLayout, $iPage, $iMetersPerMm, $iZoom, $holes, $iOsm, $px0, $py0, $px1, $py1);
    $iPdfPage->add("Q\n");
    return;
  }
  // The tiles of the row that the next strip also needs
  $tileCache = array();
  $stripY0 = $py0;
  while ($stripY0 < $py1)
  {
    $stripY1 = min($py1, (intval(floor($stripY0 / 256)) + $rowsPerStrip) * 256);
    $renderY1 = $stripY1 < $py1 ? $stripY1 + 1 : $stripY1;
    $strip = mapExportRasterWindow($iLayerId, $iZoom, $px0, $stripY0, $px1, $renderY1, $iCourseImages, $tileCache, $iSkipTile, $background,
                                   $holes);
    $name = $iPdfPage->addGdImage($strip, $colorKey);
    mapExportImageDestroy($strip);
    $y = $iLayout['mapY'] + ($iPage['top'] - (MAP_EXPORT_HALF_WORLD - $stripY0 * $resolution)) / $iMetersPerMm;
    $iPdfPage->drawImage($name, $x, $y, $width * $mmPerPixel, ($renderY1 - $stripY0) * $mmPerPixel);
    mapExportReportProgress('map', ++$done, $strips);
    // Only the tiles of the next row are needed again
    $nextRow = intval(floor($stripY1 / 256));
    foreach (array_keys($tileCache) as $key)
    {
      if (intval(explode(',', $key)[1]) < $nextRow)
      {
        if ($tileCache[$key] !== false)
        {
          mapExportImageDestroy($tileCache[$key]);
        }
        unset($tileCache[$key]);
      }
    }
    $stripY0 = $stripY1;
  }
  mapExportDrawOsmUnder($iPdfPage, $osmAt, $iLayout, $iPage, $iMetersPerMm, $iZoom, $holes, $iOsm, $px0, $py0, $px1, $py1);
  $iPdfPage->add("Q\n");
}

// OpenStreetMap over the holes of the map as one image (at its own zoom level, much smaller than at the zoom level of
// the map), put in at $iAt of the content of the page: under the map, inside its clip. Nothing when
// less than MAP_EXPORT_OSM_MIN_AREA of it would be seen (the holes are white then).
function mapExportDrawOsmUnder($iPdfPage, $iAt, $iLayout, $iPage, $iMetersPerMm, $iZoom, $iHoles, $iOsm, $iPx0, $iPy0, $iPx1, $iPy1)
{
  if (is_null($iOsm) || is_null($iHoles) || count($iHoles->cells) == 0)
  {
    return;
  }
  $mosaic = mapExportOsmMosaic($iZoom, $iHoles->cells, $iPx0, $iPy0, $iPx1, $iPy1, $iOsm);
  if (is_null($mosaic))
  {
    return;
  }
  $name = $iPdfPage->addGdImage($mosaic['image']);
  $size = 256 * $mosaic['resolution'] / $iMetersPerMm;
  $operators = $iPdfPage->imageOperators($name, $iLayout['mapX'] + ($mosaic['left'] - $iPage['left']) / $iMetersPerMm,
                                         $iLayout['mapY'] + ($iPage['top'] - $mosaic['top']) / $iMetersPerMm,
                                         imagesx($mosaic['image']) / 256 * $size, imagesy($mosaic['image']) / 256 * $size);
  mapExportImageDestroy($mosaic['image']);
  $iPdfPage->insert($iAt, $operators);
}

// The map of the page as a small JPEG (data url) for the preview, with its rectangle in mm on the page. With $iOsm
// (mapExportOsmState) OpenStreetMap is under the map where it isn't drawn, 'osm' tells if it is seen (at least
// MAP_EXPORT_OSM_MIN_AREA of it, as in the PDF).
function mapExportPreviewImage($iLayout, $iPage, $iMetersPerMm, $iLayerId, $iCourseImages, $iMaxPixels, $iOsm = null)
{
  $zoom = intval(mapExportSetting('cMAP_EXPORT_ZOOM_PREVIEW', 15));
  $resolution = mapExportResolution($zoom);
  list($px0, $py0, $px1, $py1) = mapExportPixelWindow($iPage, $zoom);
  $holes = is_null($iOsm) ? null : (object) array('cells' => array(), 'checked' => array(), 'window' => array($px0, $py0, $px1, $py1));
  $noCache = null;
  $raster = mapExportRasterWindow($iLayerId, $zoom, $px0, $py0, $px1, $py1, $iCourseImages, $noCache, null,
                                  is_null($iOsm) ? 0xFFFFFF : MAP_EXPORT_OSM_KEY, $holes);
  $width = $px1 - $px0;
  $height = $py1 - $py0;
  if (!is_null($holes))
  {
    // OpenStreetMap (made as large as the map) on white, the map over it without the colour where it isn't drawn
    $background = imagecreatetruecolor($width, $height);
    imagefill($background, 0, 0, imagecolorallocate($background, 255, 255, 255));
    $mosaic = count($holes->cells) == 0 ? null : mapExportOsmMosaic($zoom, $holes->cells, $px0, $py0, $px1, $py1, $iOsm);
    if (!is_null($mosaic))
    {
      $factor = $mosaic['resolution'] / $resolution;
      $scaled = imagecreatetruecolor(intval(round(imagesx($mosaic['image']) * $factor)), intval(round(imagesy($mosaic['image']) * $factor)));
      imagecopyresampled($scaled, $mosaic['image'], 0, 0, 0, 0, imagesx($scaled), imagesy($scaled), imagesx($mosaic['image']),
                         imagesy($mosaic['image']));
      mapExportImageDestroy($mosaic['image']);
      mapExportCopyClipped($background, $scaled, intval(round(($mosaic['left'] + MAP_EXPORT_HALF_WORLD) / $resolution)) - $px0,
                           intval(round((MAP_EXPORT_HALF_WORLD - $mosaic['top']) / $resolution)) - $py0);
      mapExportImageDestroy($scaled);
    }
    imagecolortransparent($raster, imagecolorallocate($raster, (MAP_EXPORT_OSM_KEY >> 16) & 0xFF, (MAP_EXPORT_OSM_KEY >> 8) & 0xFF,
                                                      MAP_EXPORT_OSM_KEY & 0xFF));
    imagecopy($background, $raster, 0, 0, 0, 0, $width, $height);
    mapExportImageDestroy($raster);
    $raster = $background;
  }
  $factor = min(1, $iMaxPixels / max($width, $height));
  if ($factor < 1)
  {
    $small = imagecreatetruecolor(max(1, intval(round($width * $factor))), max(1, intval(round($height * $factor))));
    imagecopyresampled($small, $raster, 0, 0, 0, 0, imagesx($small), imagesy($small), $width, $height);
    mapExportImageDestroy($raster);
    $raster = $small;
  }
  ob_start();
  imagejpeg($raster, null, 82);
  $jpeg = ob_get_clean();
  mapExportImageDestroy($raster);
  return array(
    'dataUrl' => 'data:image/jpeg;base64,' . base64_encode($jpeg),
    'x' => $iLayout['mapX'] + ($px0 * $resolution - MAP_EXPORT_HALF_WORLD - $iPage['left']) / $iMetersPerMm,
    'y' => $iLayout['mapY'] + ($iPage['top'] - (MAP_EXPORT_HALF_WORLD - $py0 * $resolution)) / $iMetersPerMm,
    'width' => $width * $resolution / $iMetersPerMm,
    'height' => $height * $resolution / $iMetersPerMm,
    'osm' => !is_null($iOsm) && $iOsm->used
  );
}

// ##########################################################
// # Courses                                                  #
// ##########################################################

// The sizes of the course symbols (mm) from the diameter of the control circle. ISOM: circle 5 mm, start triangle
// 6 mm, finish 5 and 7 mm, line 0.35 mm and number 4 mm.
function mapExportCourseSymbols($iCircleMm)
{
  $f = $iCircleMm / 5;
  return array(
    'circle' => $iCircleMm / 2,
    'triangle' => 6 * $f,
    'finishInner' => 2.5 * $f,
    'finishOuter' => 3.5 * $f,
    'line' => 0.35 * $f,
    'number' => 4 * $f
  );
}

// The course (IOF XML) as SVG on the page as mapExportCourseLayers: the lower purple (the circles and lines) clipped to
// the map and the numbers. Empty without controls.
function mapExportCourseSvg($iLayout, $iPage, $iMetersPerMm, $iCourse, $iCircleMm)
{
  $controls = $iCourse['controls'];
  if (count($controls) == 0)
  {
    return array();
  }
  $texts = '';
  $symbols = mapExportCourseSymbols($iCircleMm);
  $n = 'mapExportSvgNumber';
  $points = array();
  foreach ($controls as $control)
  {
    $points[] = mapExportPageMm($iLayout, $iPage, $iMetersPerMm, mapExportMercatorX($control['lng']), mapExportMercatorY($control['lat']));
  }
  // The radius around a control where a leg starts and ends
  $gap = function ($iControl) use ($symbols) {
    switch ($iControl['type'])
    {
      case 'START':
        return $symbols['triangle'] * 0.58;
      case 'FINISH':
        return $symbols['finishOuter'];
      case 'CROSSING':
        return 0;
    }
    return $symbols['circle'];
  };
  $svg = '';
  // The legs
  $legs = '';
  for ($i = 1; $i < count($controls); $i++)
  {
    $dx = $points[$i][0] - $points[$i - 1][0];
    $dy = $points[$i][1] - $points[$i - 1][1];
    $length = sqrt($dx * $dx + $dy * $dy);
    $start = $gap($controls[$i - 1]);
    $end = $gap($controls[$i]);
    if ($length <= $start + $end + 0.2)
    {
      continue;
    }
    $ux = $dx / $length;
    $uy = $dy / $length;
    $legs .= sprintf('M%s,%s L%s,%s ', $n($points[$i - 1][0] + $ux * $start), $n($points[$i - 1][1] + $uy * $start),
                     $n($points[$i][0] - $ux * $end), $n($points[$i][1] - $uy * $end));
  }
  if ($legs != '')
  {
    $svg .= '<path fill="none" stroke-width="' . $n($symbols['line']) . '" d="' . trim($legs) . '"/>';
  }
  // The controls, a control that is visited several times gets one circle and the numbers "3/7"
  $numbers = array();
  $number = 0;
  foreach ($controls as $index => $control)
  {
    if ($control['type'] == 'CONTROL')
    {
      $number++;
      $key = $n($points[$index][0]) . ',' . $n($points[$index][1]);
      if (!isset($numbers[$key]))
      {
        $numbers[$key] = array('index' => $index, 'numbers' => array());
        $svg .= sprintf('<circle cx="%s" cy="%s" r="%s" fill="none" stroke-width="%s"/>', $n($points[$index][0]), $n($points[$index][1]),
                        $n($symbols['circle']), $n($symbols['line']));
      }
      $numbers[$key]['numbers'][] = $number;
    }
    elseif ($control['type'] == 'FINISH')
    {
      foreach (array($symbols['finishInner'], $symbols['finishOuter']) as $radius)
      {
        $svg .= sprintf('<circle cx="%s" cy="%s" r="%s" fill="none" stroke-width="%s"/>', $n($points[$index][0]), $n($points[$index][1]),
                        $n($radius), $n($symbols['line']));
      }
    }
    elseif ($control['type'] == 'START')
    {
      // Pointing at the next control
      $angle = -M_PI / 2;
      if (isset($points[$index + 1]))
      {
        $angle = atan2($points[$index + 1][1] - $points[$index][1], $points[$index + 1][0] - $points[$index][0]);
      }
      $radius = $symbols['triangle'] / sqrt(3);
      $corners = array();
      for ($c = 0; $c < 3; $c++)
      {
        $a = $angle + $c * 2 * M_PI / 3;
        $corners[] = $n($points[$index][0] + $radius * cos($a)) . ',' . $n($points[$index][1] + $radius * sin($a));
      }
      $svg .= '<polygon fill="none" stroke-width="' . $n($symbols['line']) . '" stroke-linejoin="miter" points="' . implode(' ', $corners) . '"/>';
    }
  }
  // The numbers, where the legs are not: the direction furthest from the legs in and out
  foreach ($numbers as $control)
  {
    $index = $control['index'];
    $directions = array();
    foreach ($controls as $other => $unused)
    {
      if ($other != $index && abs($points[$other][0] - $points[$index][0]) < 0.01 && abs($points[$other][1] - $points[$index][1]) < 0.01)
      {
        continue;
      }
    }
    foreach ($controls as $visit => $unused)
    {
      if (abs($points[$visit][0] - $points[$index][0]) > 0.01 || abs($points[$visit][1] - $points[$index][1]) > 0.01)
      {
        continue;
      }
      foreach (array($visit - 1, $visit + 1) as $neighbour)
      {
        if (isset($points[$neighbour]))
        {
          $directions[] = atan2($points[$neighbour][1] - $points[$index][1], $points[$neighbour][0] - $points[$index][0]);
        }
      }
    }
    $best = -M_PI / 4;
    $bestDistance = -1;
    for ($step = 0; $step < 24; $step++)
    {
      // Upper right first
      $candidate = -M_PI / 4 + $step * M_PI / 12;
      $distance = M_PI;
      foreach ($directions as $direction)
      {
        $difference = abs(atan2(sin($candidate - $direction), cos($candidate - $direction)));
        $distance = min($distance, $difference);
      }
      if ($distance > $bestDistance + 0.01)
      {
        $best = $candidate;
        $bestDistance = $distance;
      }
    }
    $text = implode('/', $control['numbers']);
    $textWidth = mapExportTextWidth($text, $symbols['number'], false);
    // From the center to the middle of the text, so the text doesn't touch the circle in any direction
    $distance = $symbols['circle'] + 0.6 + max(abs(cos($best)) * $textWidth / 2, abs(sin($best)) * $symbols['number'] * 0.36) +
                $symbols['number'] * 0.15;
    $tx = $points[$index][0] + cos($best) * $distance;
    $ty = $points[$index][1] + sin($best) * $distance + $symbols['number'] * 0.36;
    $texts .= sprintf('<text x="%s" y="%s" font-family="Helvetica, Arial, sans-serif" font-size="%s" text-anchor="middle" stroke="none">%s</text>',
                      $n($tx), $n($ty), $n($symbols['number']), mapExportXml($text));
  }
  // The lower purple (covering, see mapExportCourseLayers) and the numbers on top of everything
  $layers = array('lower' => sprintf('<g clip-path="url(#mapClip)"><g fill="%1$s" stroke="%1$s">%2$s</g></g>',
                                     MAP_EXPORT_COURSE_COLOR, $svg));
  if ($texts != '')
  {
    $layers['number'] = sprintf('<g clip-path="url(#numberClip)"><g fill="%1$s">%2$s</g></g>', MAP_EXPORT_COURSE_COLOR,
                                $texts);
  }
  return $layers;
}

// The control description is 8 boxes (columns A-H) across, with a white edge of 2 mm, in at most 4 columns
define('MAP_EXPORT_DESCRIPTION_COLUMNS', 8);
define('MAP_EXPORT_DESCRIPTION_PAD_MM', 2);
// The white edge around an advertisement (mm), as AD_BORDER_MM
define('MAP_EXPORT_AD_BORDER_MM', 5);
// At most this many maps paid with an invoice are ordered to an email address in a day (the server mails the invoice)
define('MAP_EXPORT_INVOICES_PER_DAY', 50);
define('MAP_EXPORT_MAX_DESCRIPTION_COLUMNS', 4);

// The rows in each column of the control description (the last one can have fewer) and the number of columns, as
// descriptionColumns in courseLayout.ts
function mapExportDescriptionColumns($iRows, $iRowsPerColumn)
{
  $per = max(1, (int) ceil($iRows / MAP_EXPORT_MAX_DESCRIPTION_COLUMNS),
             min($iRows, is_null($iRowsPerColumn) ? $iRows : (int) round($iRowsPerColumn)));
  return array($per, (int) ceil($iRows / $per));
}

// The row height of the control description (in its columns, with its white edge) that fits on the map
function mapExportFittingRowMm($iRowMm, $iRows, $iLayout, $iRowsPerColumn)
{
  list($per, $count) = mapExportDescriptionColumns($iRows, $iRowsPerColumn);
  return max(1.5, min($iRowMm, ($iLayout['mapWidth'] - 2 * MAP_EXPORT_DESCRIPTION_PAD_MM) / ($count * MAP_EXPORT_DESCRIPTION_COLUMNS),
                      ($iLayout['mapHeight'] - 2 * MAP_EXPORT_DESCRIPTION_PAD_MM) / $per));
}

// The control description in black and white, in its columns (each with a thick frame) on a white background with the
// white edge, in boxes from the upper left corner of the first box, as descriptionColumnsSvg in courseLayout.ts. The
// legend of the tracks in its colours ($iColor).
function mapExportDescriptionSvg($iDescription, $iRowMm, $iRowsPerColumn, $iAnchor = 'tl', $iColor = false)
{
  $n = 'mapExportSvgNumber';
  $rows = intval($iDescription['rows']);
  list($per, $count) = mapExportDescriptionColumns($rows, $iRowsPerColumn);
  $pad = MAP_EXPORT_DESCRIPTION_PAD_MM / $iRowMm;
  $svg = $iColor ? $iDescription['svg'] : mapExportBlackAndWhite($iDescription['svg']);
  // The white, all of it or the full columns and a shorter last column (the map is seen beside it), as descriptionRectsMm
  $background = '';
  foreach (mapExportDescriptionRects($rows, $iRowMm, $iRowsPerColumn, $iAnchor) as $rect)
  {
    list($left, $top, $right, $bottom) = $rect;
    $background .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="#ffffff"/>', $n($left / $iRowMm - $pad),
                           $n($top / $iRowMm - $pad), $n(($right - $left) / $iRowMm), $n(($bottom - $top) / $iRowMm));
  }
  if ($count == 1)
  {
    return $background . $svg;
  }
  $defs = '';
  $columns = '';
  for ($k = 0; $k < $count; $k++)
  {
    $start = $k * $per;
    $height = min($per, $rows - $start);
    // The first column at the side of the anchor, the columns even at its edge
    $x = ($iAnchor[1] == 'r' ? $count - 1 - $k : $k) * MAP_EXPORT_DESCRIPTION_COLUMNS;
    $y = ($iAnchor[0] == 'b' ? $per - $height : 0) - $start;
    $box = sprintf('x="0" y="%d" width="%d" height="%d"', $start, MAP_EXPORT_DESCRIPTION_COLUMNS, $height);
    $defs .= sprintf('<clipPath id="descriptionColumn%d"><rect %s/></clipPath>', $k, $box);
    $columns .= sprintf('<g transform="translate(%d %d)"><g clip-path="url(#descriptionColumn%d)">%s</g>' .
                        '<rect %s fill="none" stroke="#000000" stroke-width="0.1"/></g>', $x, $y, $k, $svg, $box);
  }
  return '<defs>' . $defs . '</defs>' . $background . $columns;
}

// The corner of the control description closest to a corner of the paper (tl, tr, bl or br), as descriptionAnchor: it
// stays when the description is made smaller, the columns are laid out from it. The preferred one when it is as close.
function mapExportDescriptionAnchor($iX, $iY, $iWidth, $iHeight, $iLayout, $iPrefer = 'tl')
{
  $left = $iLayout['mapX'] + $iX;
  $top = $iLayout['mapY'] + $iY;
  $right = $iLayout['pageWidth'] - $left - $iWidth;
  $bottom = $iLayout['pageHeight'] - $top - $iHeight;
  $distances = array('tl' => hypot($left, $top), 'tr' => hypot($right, $top), 'bl' => hypot($left, $bottom),
                     'br' => hypot($right, $bottom));
  $best = isset($distances[$iPrefer]) ? $iPrefer : 'tl';
  $bestDistance = $distances[$best];
  foreach ($distances as $anchor => $distance)
  {
    if ($distance < $bestDistance - 0.01)
    {
      $best = $anchor;
      $bestDistance = $distance;
    }
  }
  return $best;
}

// The white of the control description (mm from the upper left corner of its white edge, [left, top, right, bottom]),
// as descriptionRectsMm: all of it, or the full columns and the shorter last column (the map in the corner opposite to
// the anchor)
function mapExportDescriptionRects($iRows, $iRowMm, $iRowsPerColumn, $iAnchor)
{
  list($per, $count) = mapExportDescriptionColumns($iRows, $iRowsPerColumn);
  $width = $count * MAP_EXPORT_DESCRIPTION_COLUMNS * $iRowMm + 2 * MAP_EXPORT_DESCRIPTION_PAD_MM;
  $height = $per * $iRowMm + 2 * MAP_EXPORT_DESCRIPTION_PAD_MM;
  $lastRows = $iRows - ($count - 1) * $per;
  if ($count == 1 || $lastRows >= $per)
  {
    return array(array(0, 0, $width, $height));
  }
  $columnMm = MAP_EXPORT_DESCRIPTION_COLUMNS * $iRowMm;
  $notchHeight = ($per - $lastRows) * $iRowMm;
  list($left, $right) = $iAnchor[1] == 'r' ? array(0, $columnMm) : array($width - $columnMm, $width);
  list($top, $bottom) = $iAnchor[0] == 'b' ? array(0, $notchHeight) : array($height - $notchHeight, $height);
  return array($left == 0 ? array($columnMm, 0, $width, $height) : array(0, 0, $width - $columnMm, $height),
               $top == 0 ? array($left, $bottom, $right, $height) : array($left, 0, $right, $top));
}

// How much the control description or an advertisement is moved in the frame (dx, dy, scale, rotation), null when not
function mapExportFrameShift($iItem, $iLayout)
{
  $frameId = isset($iLayout['frame']) ? $iLayout['frame'] : '';
  if (!isset($iItem['frames'][$frameId]) || !is_array($iItem['frames'][$frameId]))
  {
    return null;
  }
  $shift = $iItem['frames'][$frameId];
  return array('dx' => floatval($shift['dx']), 'dy' => floatval($shift['dy']),
               'scale' => isset($shift['scale']) ? floatval($shift['scale']) : 1,
               'rotation' => isset($shift['rotation']) ? floatval($shift['rotation']) : 0);
}

// The advertisement is on the page in the frame: not when it was removed in that frame (hiddenFrames) or belongs to
// another frame (onlyFrame). As adShownInFrame in courseLayout.ts.
function mapExportAdShownInFrame($iAd, $iLayout)
{
  $frameId = isset($iLayout['frame']) ? strval($iLayout['frame']) : '';
  $onlyFrame = isset($iAd['onlyFrame']) ? strval($iAd['onlyFrame']) : '';
  if ($frameId == '')
  {
    return $onlyFrame == '';
  }
  $hidden = isset($iAd['hiddenFrames']) && is_array($iAd['hiddenFrames']) ? array_map('strval', $iAd['hiddenFrames']) : array();
  return ($onlyFrame == '' || $onlyFrame == $frameId) && !in_array($frameId, $hidden, true);
}

// A value between min and max (the middle when they cross)
function mapExportClamp($iValue, $iMin, $iMax)
{
  return $iMin > $iMax ? ($iMin + $iMax) / 2 : max($iMin, min($iValue, $iMax));
}

// The control description of the page of an OCAD course, over the frame (it can be put over it in a frame): where the
// admin placed it in the map (smaller when it doesn't fit, the anchor stays, moved inside the map), then moved as the
// admin did in this frame, inside the paper. As descriptionInFrame in courseLayout.ts.
function mapExportCourseOverlaySvg($iLayout, $iPage, $iCourse)
{
  $svg = '';
  $index = isset($iPage['part']) ? $iPage['part'] : 0;
  $part = !is_null($iCourse['svg']) && isset($iCourse['svg']['parts'][$index]) ? $iCourse['svg']['parts'][$index] : null;
  // A map of a relay course: the control description of the team on the leg
  $relay = mapExportPageRelay($iCourse, $iPage);
  if (!is_null($part) && !is_null($relay))
  {
    $part['description'] = mapExportRelayDescription($iCourse['svg']['relay'], $relay['parts'], $index, $relay['team'], $relay['leg'],
                                                     $relay['code']);
  }
  $place = isset($iPage['description']) && is_array($iPage['description']) ? $iPage['description'] : null;
  if (!is_null($part) && !is_null($place) && isset($part['description']['svg'], $part['description']['rows']))
  {
    $svg .= mapExportPlacedDescriptionSvg($iLayout, $place, $part['description']);
  }
  return $svg;
}

// The control description (or the legend of the tracks, $iColor) at its place on the page (x, y, rowMm, rowsPerColumn
// and frames: mm from the upper left corner of the map), as descriptionInFrame in courseLayout.ts
function mapExportPlacedDescriptionSvg($iLayout, $iPlace, $iDescription, $iColor = false)
{
  $n = 'mapExportPreciseNumber';
  $mapX = $iLayout['mapX'];
  $mapY = $iLayout['mapY'];
  $rows = intval($iDescription['rows']);
  $rowsPerColumn = isset($iPlace['rowsPerColumn']) ? intval($iPlace['rowsPerColumn']) : null;
  $rowMm = mapExportFittingRowMm(floatval($iPlace['rowMm']), $rows, $iLayout, $rowsPerColumn);
  list($per, $count) = mapExportDescriptionColumns($rows, $rowsPerColumn);
  $columnsWidth = $count * MAP_EXPORT_DESCRIPTION_COLUMNS;
  $width = $columnsWidth * $rowMm + 2 * MAP_EXPORT_DESCRIPTION_PAD_MM;
  $height = $per * $rowMm + 2 * MAP_EXPORT_DESCRIPTION_PAD_MM;
  // Smaller in a smaller map: the anchor stays (as descriptionInFrame)
  $fullWidth = $columnsWidth * floatval($iPlace['rowMm']) + 2 * MAP_EXPORT_DESCRIPTION_PAD_MM;
  $fullHeight = $per * floatval($iPlace['rowMm']) + 2 * MAP_EXPORT_DESCRIPTION_PAD_MM;
  $anchor = mapExportDescriptionAnchor(floatval($iPlace['x']), floatval($iPlace['y']), $fullWidth, $fullHeight, $iLayout);
  $x = floatval($iPlace['x']) + ($anchor[1] == 'r' ? $fullWidth - $width : 0);
  $y = floatval($iPlace['y']) + ($anchor[0] == 'b' ? $fullHeight - $height : 0);
  $x = max(0, min($x, $iLayout['mapWidth'] - $width));
  $y = max(0, min($y, $iLayout['mapHeight'] - $height));
  $shift = mapExportFrameShift($iPlace, $iLayout);
  if (!is_null($shift))
  {
    $x = max(-$mapX, min($x + $shift['dx'], $iLayout['pageWidth'] - $mapX - $width));
    $y = max(-$mapY, min($y + $shift['dy'], $iLayout['pageHeight'] - $mapY - $height));
  }
  return sprintf('<g transform="translate(%s %s) scale(%s)">%s</g>',
                 $n($mapX + $x + MAP_EXPORT_DESCRIPTION_PAD_MM), $n($mapY + $y + MAP_EXPORT_DESCRIPTION_PAD_MM), $n($rowMm),
                 mapExportDescriptionSvg($iDescription, $rowMm, $rowsPerColumn,
                                         mapExportDescriptionAnchor($x, $y, $width, $height, $iLayout, $anchor), $iColor));
}

// The white areas of an OCAD course (IMapCourse.whiteAreas, on all its pages in all scales): over the map and under
// the course, clipped to the map. The corners in Google Mercator, moved in the frame (as
// whiteAreaInFrame, Mercator meters).
function mapExportCourseWhiteSvg($iLayout, $iPage, $iMetersPerMm, $iCourse)
{
  $n = 'mapExportPreciseNumber';
  $svg = '';
  foreach (mapExportCourseWhitePolygons($iLayout, $iPage, $iMetersPerMm, $iCourse) as $polygon)
  {
    $d = '';
    foreach ($polygon as $i => $point)
    {
      $d .= ($i == 0 ? 'M' : 'L') . $n($point[0]) . ' ' . $n($point[1]);
    }
    $svg .= '<path d="' . $d . 'Z" fill="#ffffff"/>';
  }
  return $svg == '' ? '' : '<g clip-path="url(#mapClip)">' . $svg . '</g>';
}

// The white areas of an OCAD course on the page (see mapExportCourseWhiteSvg): the corners of each in mm on the page
function mapExportCourseWhitePolygons($iLayout, $iPage, $iMetersPerMm, $iCourse)
{
  $polygons = array();
  foreach (mapExportCourseWhiteMercator($iLayout, $iCourse) as $mercator)
  {
    $polygon = array();
    foreach ($mercator as $point)
    {
      $polygon[] = array($iLayout['mapX'] + ($point[0] - $iPage['left']) / $iMetersPerMm, $iLayout['mapY'] + ($iPage['top'] - $point[1]) / $iMetersPerMm);
    }
    $polygons[] = $polygon;
  }
  return $polygons;
}

// The white areas of an OCAD course in the frame of the layout: the corners of each in Google Mercator (moved in the
// frame), the same on every page
function mapExportCourseWhiteMercator($iLayout, $iCourse)
{
  $areas = !is_null($iCourse) && $iCourse['sourceType'] == 'SVG' && !is_null($iCourse['svg']) && isset($iCourse['svg']['whiteAreas']) &&
           is_array($iCourse['svg']['whiteAreas']) ? $iCourse['svg']['whiteAreas'] : array();
  $polygons = array();
  foreach ($areas as $area)
  {
    $shift = mapExportFrameShift($area, $iLayout);
    $polygon = array();
    foreach ($area['points'] as $point)
    {
      $polygon[] = array(floatval($point[0]) + (is_null($shift) ? 0 : $shift['dx']), floatval($point[1]) + (is_null($shift) ? 0 : $shift['dy']));
    }
    $polygons[] = $polygon;
  }
  return $polygons;
}

// The white areas of a course as the browser saves them (IMapCourse.whiteAreas): at most 20, each 3 to 100 corners in
// Google Mercator and moved in the frames (Mercator meters). Null when something is wrong.
function mapExportValidWhiteAreas($iAreas)
{
  if (is_null($iAreas))
  {
    return array();
  }
  $iAreas = json_decode(json_encode($iAreas), true);
  if (!is_array($iAreas) || count($iAreas) > 20)
  {
    return null;
  }
  $areas = array();
  foreach ($iAreas as $inputArea)
  {
    $points = isset($inputArea['points']) ? $inputArea['points'] : null;
    if (!is_array($points) || count($points) < 3 || count($points) > 100)
    {
      return null;
    }
    $valid = array();
    foreach ($points as $point)
    {
      if (!is_array($point) || count($point) != 2 || !isset($point[0], $point[1]) || !is_numeric($point[0]) || !is_numeric($point[1]) ||
          abs($point[0]) > MAP_EXPORT_HALF_WORLD || abs($point[1]) > MAP_EXPORT_HALF_WORLD)
      {
        return null;
      }
      $valid[] = array(round(floatval($point[0]), 2), round(floatval($point[1]), 2));
    }
    $frames = mapExportValidFrameShifts(isset($inputArea['frames']) ? $inputArea['frames'] : null, false);
    if (is_null($frames))
    {
      return null;
    }
    $area = array('points' => $valid);
    if (count($frames) > 0)
    {
      $area['frames'] = $frames;
    }
    $areas[] = $area;
  }
  return $areas;
}

// The advertisements on a page of an OCAD course (ICoursePrintPage.ads), over the map and the course and under the
// frame: each advertisement (as adInFrame) on white that follows the outside of its
// logo (its outline, the whole picture without one) with a white edge (MAP_EXPORT_AD_BORDER_MM, mapExportAdShapeMm),
// the picture clipped to it (the white around the logo in a PNG or JPEG is not drawn over the map).
function mapExportCourseAdsSvg($iLayout, $iPage)
{
  static $clips = 0;
  $n = 'mapExportPreciseNumber';
  $mapX = $iLayout['mapX'];
  $mapY = $iLayout['mapY'];
  $border = 2 * MAP_EXPORT_AD_BORDER_MM;
  $ads = isset($iPage['ads']) && is_array($iPage['ads']) ? $iPage['ads'] : array();
  // Not the ones removed in this frame or of another frame
  $ads = array_values(array_filter($ads, function ($ad) use ($iLayout) { return mapExportAdShownInFrame((array) $ad, $iLayout); }));
  $pictures = mapExportAdPictures(array_column($ads, 'adId'));
  $adsSvg = '';
  foreach ($ads as $ad)
  {
    if (!isset($pictures[$ad['adId']]))
    {
      continue;
    }
    $picture = $pictures[$ad['adId']];
    $aspect = $picture['height'] / max(1, $picture['width']);
    list($halfWidth, $halfHeight) = mapExportTurnedHalfSize($ad['width'] + $border, $ad['width'] * $aspect + $border, $ad['rotation']);
    $x = mapExportClamp(floatval($ad['x']), $halfWidth, $iLayout['mapWidth'] - $halfWidth);
    $y = mapExportClamp(floatval($ad['y']), $halfHeight, $iLayout['mapHeight'] - $halfHeight);
    $width = floatval($ad['width']);
    $rotation = floatval($ad['rotation']);
    $shift = mapExportFrameShift($ad, $iLayout);
    if (!is_null($shift))
    {
      $width *= $shift['scale'];
      $rotation += $shift['rotation'];
      list($halfWidth, $halfHeight) = mapExportTurnedHalfSize($width + $border, $width * $aspect + $border, $rotation);
      $x = mapExportClamp($x + $shift['dx'], $halfWidth - $mapX, $iLayout['pageWidth'] - $mapX - $halfWidth);
      $y = mapExportClamp($y + $shift['dy'], $halfHeight - $mapY, $iLayout['pageHeight'] - $mapY - $halfHeight);
    }
    $height = $width * $aspect;
    $box = sprintf('x="%s" y="%s" width="%s" height="%s" preserveAspectRatio="none"', $n(-$width / 2), $n(-$height / 2), $n($width),
                   $n($height));
    $points = implode(' ', array_map(function ($p) use ($n) { return $n($p[0]) . ',' . $n($p[1]); },
                                     mapExportAdShapeMm(isset($ad['outline']) ? mapExportValidAdOutline($ad['outline']) : null, $width, $height,
                                                        MAP_EXPORT_AD_BORDER_MM)));
    $clips++;
    // An SVG as vectors (an svg in the svg), a PNG or JPEG as an image
    $adsSvg .= sprintf('<g transform="translate(%s %s) rotate(%s)"><clipPath id="adClip%d"><polygon points="%s"/></clipPath>' .
                       '<polygon points="%s" fill="#ffffff"/><g clip-path="url(#adClip%d)">%s</g></g>',
                       $n($mapX + $x), $n($mapY + $y), $n($rotation), $clips, $points, $points, $clips,
                       isset($picture['svg'])
                         ? sprintf('<svg %s viewBox="%s">%s</svg>', $box, $picture['viewBox'], $picture['svg'])
                         : sprintf('<image %s href="%s"/>', $box, $picture['dataUrl']));
  }
  return $adsSvg;
}

// The path of a polygon (corners in mm), moved dx, dy
function mapExportPolygonPath($iPoints, $iDx, $iDy)
{
  $n = 'mapExportPreciseNumber';
  $d = '';
  foreach ($iPoints as $i => $point)
  {
    $d .= ($i == 0 ? 'M' : 'L') . $n($iDx + floatval($point[0])) . ' ' . $n($iDy + floatval($point[1]));
  }
  return $d . 'Z';
}

// A polygon of the browser: 3 to 100 corners [x, y] in mm, null when it is something else
function mapExportValidMmPolygon($iPoints)
{
  if (!is_array($iPoints) || count($iPoints) < 3 || count($iPoints) > 100)
  {
    return null;
  }
  $points = array();
  foreach ($iPoints as $point)
  {
    if (!is_array($point) || count($point) != 2 || !isset($point[0], $point[1]) || !is_numeric($point[0]) || !is_numeric($point[1]) ||
        abs($point[0]) > 2000 || abs($point[1]) > 2000)
    {
      return null;
    }
    $points[] = array(round(floatval($point[0]), 2), round(floatval($point[1]), 2));
  }
  return $points;
}

// Half the width and height of the box around a turned rectangle
function mapExportTurnedHalfSize($iWidth, $iHeight, $iRotation)
{
  $a = deg2rad($iRotation);
  return array((abs($iWidth * cos($a)) + abs($iHeight * sin($a))) / 2, (abs($iWidth * sin($a)) + abs($iHeight * cos($a))) / 2);
}

// ##########################################################
// # Advertisements                                           #
// ##########################################################

// Is the table of the advertisements (MAP_ADS) in the database (the MAP_ADS part of sportclub_patch_2.8.sql)
function mapExportHasAdsTable()
{
  static $has = null;
  if (is_null($has))
  {
    $result = \db\mysql_query("SHOW TABLES LIKE 'MAP_ADS'");
    $has = $result !== false && \db\mysql_num_rows($result) > 0;
  }
  return $has;
}

// The outside of the logo of an advertisement on a page (ICoursePageAd.outline, adOutline.ts): 3 to 48 corners in parts
// of the width and height of the picture (0-1), null when it is something else
function mapExportValidAdOutline($iOutline)
{
  if (!is_array($iOutline) || count($iOutline) < 3 || count($iOutline) > 48)
  {
    return null;
  }
  $valid = array();
  foreach ($iOutline as $point)
  {
    $point = is_object($point) ? (array) $point : $point;
    if (!is_array($point) || count($point) != 2 || !isset($point[0], $point[1]) || !is_numeric($point[0]) || !is_numeric($point[1]))
    {
      return null;
    }
    $x = floatval($point[0]);
    $y = floatval($point[1]);
    if ($x < 0 || $x > 1 || $y < 0 || $y > 1)
    {
      return null;
    }
    $valid[] = array(round($x, 4), round($y, 4));
  }
  return $valid;
}

// The white under an advertisement $iWidth x $iHeight mm, as adShapeMm in adOutline.ts: the outline of its logo (the
// whole picture without one) with an edge of $iBorder mm, round outside the corners. Mm from its middle, x right and y
// down, not turned.
function mapExportAdShapeMm($iOutline, $iWidth, $iHeight, $iBorder)
{
  $corners = is_null($iOutline) ? array(array(0, 0), array(1, 0), array(1, 1), array(0, 1)) : $iOutline;
  $toMm = function ($iCorners) use ($iWidth, $iHeight)
  {
    return array_map(function ($p) use ($iWidth, $iHeight) { return array(($p[0] - 0.5) * $iWidth, ($p[1] - 0.5) * $iHeight); }, $iCorners);
  };
  $doubleArea = function ($iPoints)
  {
    $sum = 0;
    $count = count($iPoints);
    for ($i = 0; $i < $count; $i++)
    {
      $next = $iPoints[($i + 1) % $count];
      $sum += $iPoints[$i][0] * $next[1] - $next[0] * $iPoints[$i][1];
    }
    return $sum;
  };
  $points = $toMm($corners);
  if (abs($doubleArea($points)) < 1e-6)
  {
    $points = $toMm(array(array(0, 0), array(1, 0), array(1, 1), array(0, 1)));
  }
  // Turning one way (with the outward normal of an edge (dy, -dx))
  if ($doubleArea($points) < 0)
  {
    $points = array_reverse($points);
  }
  $normal = function ($a, $b)
  {
    $length = hypot($b[0] - $a[0], $b[1] - $a[1]);
    $length = $length > 0 ? $length : 1;
    return atan2(-($b[0] - $a[0]) / $length, ($b[1] - $a[1]) / $length);
  };
  $count = count($points);
  $shape = array();
  foreach ($points as $i => $p)
  {
    $before = $normal($points[($i + $count - 1) % $count], $p);
    $after = $normal($p, $points[($i + 1) % $count]);
    // Around the corner from the normal of the edge before it to the normal of the edge after it, at most 15 degrees a
    // step
    $turn = $after - $before;
    while ($turn < 0)
    {
      $turn += 2 * M_PI;
    }
    while ($turn >= 2 * M_PI)
    {
      $turn -= 2 * M_PI;
    }
    if ($turn > 2 * M_PI - 1e-9)
    {
      $turn = 0;
    }
    $steps = max(1, (int) ceil($turn / (M_PI / 12)));
    for ($step = 0; $step <= $steps; $step++)
    {
      $angle = $before + $turn * $step / $steps;
      $shape[] = array($p[0] + $iBorder * cos($angle), $p[1] + $iBorder * sin($angle));
    }
  }
  return $shape;
}

// The advertisements of the library (without the pictures), the oldest first
function mapExportLoadAds()
{
  $ads = array();
  if (!mapExportHasAdsTable())
  {
    return $ads;
  }
  $result = sqlQueryOrError("SELECT AD_ID, TITLE, MIME, WIDTH, HEIGHT FROM MAP_ADS ORDER BY AD_ID");
  while ($row = \db\mysql_fetch_assoc($result))
  {
    $ads[] = array('adId' => intval($row['AD_ID']), 'title' => $row['TITLE'], 'width' => intval($row['WIDTH']),
                   'height' => intval($row['HEIGHT']), 'mime' => $row['MIME']);
  }
  \db\mysql_free_result($result);
  return $ads;
}

// An SVG advertisement as the browser made it (src/components/mapExport/adSvg.ts), null when it has anything else than
// what the PDF draws (shapes, groups, text, clip paths, PNG/JPEG data urls): no scripts, styles, links or entities. Its
// size (the viewBox with the longer side 1000, as the browser sets width and height), the viewBox and what is in it.
function mapExportValidAdSvg($iSvg)
{
  if (!is_string($iSvg) || $iSvg == '' || strlen($iSvg) > 5 * 1024 * 1024 || preg_match('/<!DOCTYPE|<!ENTITY/i', $iSvg))
  {
    return null;
  }
  $document = new DOMDocument();
  $previous = libxml_use_internal_errors(true);
  $loaded = $document->loadXML($iSvg, LIBXML_NONET);
  libxml_clear_errors();
  libxml_use_internal_errors($previous);
  $svgNs = 'http://www.w3.org/2000/svg';
  $root = $loaded ? $document->documentElement : null;
  if (is_null($root) || !is_null($document->doctype) || $root->localName != 'svg' || $root->namespaceURI != $svgNs)
  {
    return null;
  }
  preg_match_all('/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/', $root->getAttribute('viewBox'), $matches);
  $viewBox = array_map('floatval', $matches[0]);
  if (count($viewBox) != 4 || $viewBox[2] <= 0 || $viewBox[3] <= 0)
  {
    return null;
  }
  $elements = array('svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'image', 'defs',
                    'clipPath');
  $attributes = array('x', 'y', 'width', 'height', 'viewBox', 'preserveAspectRatio', 'transform', 'd', 'points', 'cx', 'cy', 'r', 'rx',
                      'ry', 'x1', 'y1', 'x2', 'y2', 'id', 'clipPathUnits', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-opacity',
                      'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'visibility',
                      'font-size', 'font-weight', 'font-style', 'font-family', 'text-anchor', 'opacity', 'clip-path', 'href');
  $valid = function ($iElement) use (&$valid, $elements, $attributes, $svgNs) {
    foreach ($iElement->attributes as $attribute)
    {
      $value = $attribute->value;
      if (!is_null($attribute->namespaceURI) || !in_array($attribute->name, $attributes, true) ||
          ($attribute->name == 'href' && ($iElement->localName != 'image' ||
                                          !preg_match('/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/', $value))) ||
          ($attribute->name == 'clip-path' && !preg_match('/^url\(#[A-Za-z0-9_.:-]+\)$/', $value)) ||
          ($attribute->name == 'id' && !preg_match('/^[A-Za-z0-9_.:-]+$/', $value)) ||
          (!in_array($attribute->name, array('href', 'clip-path'), true) && preg_match('/url\(|javascript|expression|[<>]/i', $value)))
      {
        return false;
      }
    }
    foreach ($iElement->childNodes as $child)
    {
      if ($child->nodeType == XML_TEXT_NODE)
      {
        if (!in_array($iElement->localName, array('text', 'tspan'), true) && trim($child->nodeValue) != '')
        {
          return false;
        }
        continue;
      }
      if ($child->nodeType != XML_ELEMENT_NODE || $child->namespaceURI != $svgNs || !in_array($child->localName, $elements, true) ||
          !$valid($child))
      {
        return false;
      }
    }
    return true;
  };
  if (!$valid($root))
  {
    return null;
  }
  $content = '';
  foreach ($root->childNodes as $child)
  {
    if ($child->nodeType == XML_ELEMENT_NODE)
    {
      $content .= $document->saveXML($child);
    }
  }
  $longer = max($viewBox[2], $viewBox[3]);
  return array('svg' => $content, 'viewBox' => implode(' ', array_map('mapExportPreciseNumber', $viewBox)),
               'width' => max(1, intval(round(1000 * $viewBox[2] / $longer))),
               'height' => max(1, intval(round(1000 * $viewBox[3] / $longer))));
}

// The pictures of the advertisements (adId => dataUrl or svg and viewBox, width, height), the ones that are left in
// the library
function mapExportAdPictures($iAdIds)
{
  static $pictures = array();
  $ids = array_values(array_unique(array_map('intval', $iAdIds)));
  $missing = array_values(array_diff($ids, array_keys($pictures)));
  if (count($missing) > 0 && mapExportHasAdsTable())
  {
    foreach ($missing as $id)
    {
      $pictures[$id] = null;
    }
    $result = sqlQueryOrError("SELECT AD_ID, MIME, WIDTH, HEIGHT, IMAGE FROM MAP_ADS WHERE AD_ID IN (" . implode(',', $missing) . ")");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      if ($row['MIME'] == 'image/svg+xml')
      {
        // The vectors are drawn in the PDF (an svg in the svg of the page)
        $svg = mapExportValidAdSvg($row['IMAGE']);
        if (!is_null($svg))
        {
          $pictures[intval($row['AD_ID'])] = $svg;
        }
        continue;
      }
      $pictures[intval($row['AD_ID'])] = array('dataUrl' => 'data:' . $row['MIME'] . ';base64,' . base64_encode($row['IMAGE']),
                                               'width' => intval($row['WIDTH']), 'height' => intval($row['HEIGHT']));
    }
    \db\mysql_free_result($result);
  }
  $found = array();
  foreach ($ids as $id)
  {
    if (isset($pictures[$id]))
    {
      $found[$id] = $pictures[$id];
    }
  }
  return $found;
}

// The part of an OCAD course on the page in the order of the IOF (see mapExportCourseSvgPart): array(role => SVG) with
// the roles 'white' (the white for the course overprint), 'lower' (the lower purple and the other colours), 'upper' (the
// upper purple) and 'number' (the control numbers), each clipped to the map
// (the numbers to the map and MAP_EXPORT_NUMBER_MARGIN_MM around it, numberClip). The lower purple covers the map (not
// multiplied, it looked too transparent): the black, blue and brown of the vector maps are drawn over it where IOF says
// so (mapExportDrawMap), where the map is PNG tiles (and in the preview) they are under it. A course saved before the
// roles were in it is one SVG over the whole map: array('all' => SVG), also covering. Empty when the part isn't there.
function mapExportCourseLayers($iLayout, $iPage, $iMetersPerMm, $iCourse)
{
  $svg = mapExportCourseSvgPart($iLayout, $iPage, $iMetersPerMm, $iCourse);
  if ($svg == '')
  {
    return array();
  }
  if (strpos($svg, 'data-o="') === false)
  {
    return array('all' => str_replace(' style="mix-blend-mode:multiply"', '', $svg));
  }
  // The groups of the colours are at the top of the part, in <g ...><g transform="...">part</g></g>
  $document = new DOMDocument();
  $previous = libxml_use_internal_errors(true);
  $loaded = $document->loadXML($svg, LIBXML_NONET);
  libxml_clear_errors();
  libxml_use_internal_errors($previous);
  $inner = $loaded ? $document->documentElement->firstChild : null;
  if (is_null($inner) || $inner->nodeType != XML_ELEMENT_NODE)
  {
    return array('all' => $svg);
  }
  $roles = array('white' => '', 'lower' => '', 'upper' => '', 'number' => '');
  $defs = '';
  foreach ($inner->childNodes as $child)
  {
    if ($child->nodeType != XML_ELEMENT_NODE)
    {
      continue;
    }
    if ($child->localName == 'defs')
    {
      $defs .= $document->saveXML($child);
      continue;
    }
    $role = $child->getAttribute('data-o');
    $role = isset($roles[$role]) ? $role : 'lower';
    $child->removeAttribute('data-o');
    // Not multiplied (courses made before the lower purple was covering)
    $child->removeAttribute('style');
    $roles[$role] .= $document->saveXML($child);
  }
  $transform = $inner->getAttribute('transform');
  $layers = array();
  foreach ($roles as $role => $content)
  {
    if ($content != '')
    {
      $layers[$role] = sprintf('<g clip-path="url(#%s)"><g transform="%s">%s%s</g></g>',
                               $role == 'number' ? 'numberClip' : 'mapClip', $transform, $defs, $content);
      // The clip paths of the hatches once
      $defs = '';
    }
  }
  return $layers;
}

// The control numbers are on top of everything, also over the frame this far (mm) from the map (the course is at least
// cMAP_EXPORT_COURSE_MARGIN_MM from the edge of the map, numbers of controls on another page aren't seen further out)
define('MAP_EXPORT_NUMBER_MARGIN_MM', 5);

// The part of an OCAD course on the page (the part of the page, see mapExportItemPages): its SVG is in Google Mercator
// meters from the origin of the course with the y axis down, moved and scaled to mm on the page, and clipped to the
// map. The colours are as in OCAD, the purple multiplied on the map.
function mapExportCourseSvgPart($iLayout, $iPage, $iMetersPerMm, $iCourse)
{
  $index = isset($iPage['part']) ? $iPage['part'] : 0;
  if (is_null($iCourse['svg']) || !isset($iCourse['svg']['parts'][$index]))
  {
    return '';
  }
  $part = $iCourse['svg']['parts'][$index];
  $partSvg = $part['svg'];
  // A map of a relay course: only the variants of the team on the leg, with its numbers
  $relay = mapExportPageRelay($iCourse, $iPage);
  if (!is_null($relay))
  {
    list($keep, $numbers) = mapExportRelayPathKeys($relay['parts'], $index);
    $partSvg = mapExportRelaySvg($partSvg, $keep, $numbers);
  }
  list($originX, $originY) = array_map('floatval', $iCourse['svg']['origin']);
  $svg = sprintf('<g clip-path="url(#mapClip)"><g transform="translate(%s %s) scale(%s)">%s</g></g>',
                 mapExportPreciseNumber($iLayout['mapX'] + ($originX - $iPage['left']) / $iMetersPerMm),
                 mapExportPreciseNumber($iLayout['mapY'] + ($iPage['top'] - $originY) / $iMetersPerMm),
                 mapExportPreciseNumber(1 / $iMetersPerMm), $partSvg);
  // The advertisements are drawn after the course (mapExportCourseAdsSvg), the control description over the frame
  // (mapExportCourseOverlaySvg)
  return $svg;
}

// The control description in black and white (as printed by the IOF): every colour but white is black, not
// transparent (courses saved before were drawn in the colours of OCAD)
function mapExportBlackAndWhite($iSvg)
{
  $svg = preg_replace_callback('/#[0-9a-fA-F]{6}\b/', function ($iMatch) {
    return strtolower($iMatch[0]) == '#ffffff' ? $iMatch[0] : '#000000';
  }, $iSvg);
  return preg_replace('/ opacity="[0-9.]+"/', '', $svg);
}

// The id of a frame of the club (letters, digits and _)
function mapExportValidFrameId($iFrameId)
{
  return $iFrameId != '' && strlen($iFrameId) <= 64 && !preg_match('/[^a-zA-Z0-9_]/', $iFrameId);
}

// How much a control description ($iTurns false: only moved) or an advertisement is moved (mm), larger (times) and turned
// (degrees) in each frame of the club (the id of the frame => dx, dy, scale, rotation), null when something is wrong
function mapExportValidFrameShifts($iFrames, $iTurns)
{
  if (is_null($iFrames))
  {
    return array();
  }
  $iFrames = (array) $iFrames;
  if (count($iFrames) > 20)
  {
    return null;
  }
  $frames = array();
  foreach ($iFrames as $frameId => $shift)
  {
    $frameId = strval($frameId);
    $shift = (array) $shift;
    if ($frameId == '' || preg_match('/[^a-zA-Z0-9_]/', $frameId) || !isset($shift['dx'], $shift['dy']) || !is_numeric($shift['dx']) ||
        !is_numeric($shift['dy']) || abs($shift['dx']) > 1000 || abs($shift['dy']) > 1000)
    {
      return null;
    }
    $valid = array('dx' => round(floatval($shift['dx']), 2), 'dy' => round(floatval($shift['dy']), 2));
    if ($iTurns && isset($shift['scale']))
    {
      if (!is_numeric($shift['scale']) || $shift['scale'] < 0.05 || $shift['scale'] > 20)
      {
        return null;
      }
      $valid['scale'] = round(floatval($shift['scale']), 4);
    }
    if ($iTurns && isset($shift['rotation']))
    {
      if (!is_numeric($shift['rotation']) || abs($shift['rotation']) > 720)
      {
        return null;
      }
      $valid['rotation'] = round(floatval($shift['rotation']), 2);
    }
    $frames[$frameId] = $valid;
  }
  return $frames;
}

// The template of the pages that some OCAD courses of the package share (the admin edits it, each course is saved with
// its own layouts made from it): the courses (at least 2), the layouts with the changes of each course and the white
// areas. Only the admin client reads the layouts of the template (the server prints the layouts of each course, they
// are checked by mapExportValidCourseLayouts), so they are only checked for their size. Null when something is wrong.
function mapExportValidLayoutTemplate($iTemplate, $iPackageId)
{
  $template = json_decode(json_encode($iTemplate), true);
  if (!is_array($template) || !isset($template['courseIds'], $template['layouts']) || !is_array($template['courseIds']) ||
      !is_array($template['layouts']) || count($template['layouts']) == 0 || count($template['courseIds']) > 100)
  {
    return null;
  }
  $courseIds = array();
  foreach ($template['courseIds'] as $courseId)
  {
    if (!is_numeric($courseId))
    {
      return null;
    }
    $courseIds[] = intval($courseId);
  }
  $courseIds = array_values(array_unique($courseIds));
  if (count($courseIds) < 2 || strlen(json_encode($template['layouts'])) > 2000000)
  {
    return null;
  }
  $row = sqlFirstRow(sprintf("SELECT COUNT(*) AS N FROM MAP_PACKAGE_COURSES WHERE PACKAGE_ID = %d AND SOURCE_TYPE = 'SVG' AND COURSE_ID IN (%s)",
                             $iPackageId, implode(',', $courseIds)));
  $whiteAreas = mapExportValidWhiteAreas(isset($template['whiteAreas']) ? $template['whiteAreas'] : array());
  if (is_null($row) || intval($row['N']) != count($courseIds) || is_null($whiteAreas))
  {
    return null;
  }
  return array('courseIds' => $courseIds, 'layouts' => array_values($template['layouts']), 'whiteAreas' => $whiteAreas);
}

// The courses are taken out of the shared templates of the package: they have no template, and the other courses no
// longer share with them (a template of less than 2 courses is removed). The layouts of the courses stay as they are.
function mapExportLeaveLayoutTemplates($iPackageId, $iCourseIds)
{
  $result = sqlQueryOrError(sprintf("SELECT COURSE_ID, CONTROLS FROM MAP_PACKAGE_COURSES WHERE PACKAGE_ID = %d AND SOURCE_TYPE = 'SVG'",
                                    $iPackageId));
  $changed = array();
  while ($row = \db\mysql_fetch_assoc($result))
  {
    $svg = is_null($row['CONTROLS']) ? null : json_decode($row['CONTROLS'], true);
    if (!is_array($svg) || !isset($svg['layoutTemplate']['courseIds']) || !is_array($svg['layoutTemplate']['courseIds']))
    {
      continue;
    }
    $courseId = intval($row['COURSE_ID']);
    $left = array_values(array_diff(array_map('intval', $svg['layoutTemplate']['courseIds']), $iCourseIds));
    if (!in_array($courseId, $iCourseIds, true) && count($left) == count($svg['layoutTemplate']['courseIds']))
    {
      continue;
    }
    if (in_array($courseId, $iCourseIds, true) || count($left) < 2)
    {
      unset($svg['layoutTemplate']);
    }
    else
    {
      $svg['layoutTemplate']['courseIds'] = $left;
    }
    $changed[$courseId] = $svg;
  }
  \db\mysql_free_result($result);
  foreach ($changed as $courseId => $svg)
  {
    sqlQueryOrError(sprintf("UPDATE MAP_PACKAGE_COURSES SET CONTROLS = %s WHERE COURSE_ID = %d",
                            "'" . \db\mysql_real_escape_string(json_encode($svg)) . "'", $courseId));
  }
}

// The layouts of an OCAD course from the admin, null when something is wrong: how it is printed in each scale (one of
// $iScales) and paper, at most one layout for each, with the orientation and the pages (the middle in Google Mercator,
// the part of the course, at least one page for each part, its own orientation) and where the control description is
// on a page (mm from the upper left corner of the map, the height of a row in mm, null when the page has none)
function mapExportValidCourseLayouts($iLayouts, $iPartCount, $iScales)
{
  global $cMAP_EXPORT_PAPERS, $cMAP_EXPORT_ORIENTATIONS;
  if (!is_array($iLayouts) || count($iLayouts) > 40)
  {
    return null;
  }
  list($maxCols, $maxRows) = mapExportMaxGrid();
  $layouts = array();
  $keys = array();
  foreach ($iLayouts as $input)
  {
    $input = (array) $input;
    $scale = isset($input['scale']) && is_numeric($input['scale']) ? intval($input['scale']) : 0;
    $paper = isset($input['paper']) ? $input['paper'] : null;
    $orientation = isset($input['orientation']) ? $input['orientation'] : null;
    if (!in_array($scale, $iScales, true) || !in_array($paper, $cMAP_EXPORT_PAPERS, true) ||
        !in_array($orientation, $cMAP_EXPORT_ORIENTATIONS, true) || in_array($scale . $paper, $keys, true) ||
        !isset($input['pages']) || !is_array($input['pages']) || count($input['pages']) == 0 ||
        count($input['pages']) > $maxCols * $maxRows * $iPartCount)
    {
      return null;
    }
    $keys[] = $scale . $paper;
    $pages = array();
    $parts = array();
    foreach ($input['pages'] as $inputPage)
    {
      $inputPage = (array) $inputPage;
      $part = isset($inputPage['part']) && is_numeric($inputPage['part']) ? intval($inputPage['part']) : -1;
      if ($part < 0 || $part >= $iPartCount || !isset($inputPage['x'], $inputPage['y']) || !is_numeric($inputPage['x']) ||
          !is_numeric($inputPage['y']) || abs($inputPage['x']) > MAP_EXPORT_HALF_WORLD || abs($inputPage['y']) > MAP_EXPORT_HALF_WORLD)
      {
        return null;
      }
      $description = null;
      if (isset($inputPage['description']) && !is_null($inputPage['description']))
      {
        $place = (array) $inputPage['description'];
        if (!isset($place['x'], $place['y'], $place['rowMm']) || !is_numeric($place['x']) || !is_numeric($place['y']) ||
            !is_numeric($place['rowMm']) || $place['x'] < 0 || $place['y'] < 0 || $place['x'] > 1000 || $place['y'] > 1000 ||
            $place['rowMm'] < 2 || $place['rowMm'] > 20)
        {
          return null;
        }
        $description = array('x' => round(floatval($place['x']), 2), 'y' => round(floatval($place['y']), 2),
                             'rowMm' => round(floatval($place['rowMm']), 2));
        // The rows in each column (all in one when missing)
        if (isset($place['rowsPerColumn']))
        {
          if (!is_numeric($place['rowsPerColumn']) || $place['rowsPerColumn'] < 1 || $place['rowsPerColumn'] > 200)
          {
            return null;
          }
          $description['rowsPerColumn'] = intval($place['rowsPerColumn']);
        }
        $frames = mapExportValidFrameShifts(isset($place['frames']) ? $place['frames'] : null, false);
        if (is_null($frames))
        {
          return null;
        }
        if (count($frames) > 0)
        {
          $description['frames'] = $frames;
        }
      }
      // The advertisements on the page
      $ads = array();
      if (isset($inputPage['ads']) && !is_null($inputPage['ads']))
      {
        if (!is_array($inputPage['ads']) || count($inputPage['ads']) > 20)
        {
          return null;
        }
        foreach ($inputPage['ads'] as $inputAd)
        {
          $inputAd = (array) $inputAd;
          foreach (array('adId', 'x', 'y', 'width', 'rotation') as $key)
          {
            if (!isset($inputAd[$key]) || !is_numeric($inputAd[$key]))
            {
              return null;
            }
          }
          if ($inputAd['adId'] < 1 || abs($inputAd['x']) > 1000 || abs($inputAd['y']) > 1000 || $inputAd['width'] < 1 ||
              $inputAd['width'] > 1000 || abs($inputAd['rotation']) > 360)
          {
            return null;
          }
          $ad = array('adId' => intval($inputAd['adId']), 'x' => round(floatval($inputAd['x']), 2), 'y' => round(floatval($inputAd['y']), 2),
                      'width' => round(floatval($inputAd['width']), 2), 'rotation' => round(floatval($inputAd['rotation']), 2));
          $frames = mapExportValidFrameShifts(isset($inputAd['frames']) ? $inputAd['frames'] : null, true);
          if (is_null($frames))
          {
            return null;
          }
          if (count($frames) > 0)
          {
            $ad['frames'] = $frames;
          }
          // Only in one frame, or removed in some frames (frame ids)
          if (isset($inputAd['onlyFrame']) && !is_null($inputAd['onlyFrame']))
          {
            if (!is_string($inputAd['onlyFrame']) || !mapExportValidFrameId($inputAd['onlyFrame']))
            {
              return null;
            }
            $ad['onlyFrame'] = $inputAd['onlyFrame'];
          }
          if (isset($inputAd['hiddenFrames']) && !is_null($inputAd['hiddenFrames']))
          {
            $hidden = (array) $inputAd['hiddenFrames'];
            if (count($hidden) > 20)
            {
              return null;
            }
            foreach ($hidden as $frameId)
            {
              if (!is_string($frameId) || !mapExportValidFrameId($frameId))
              {
                return null;
              }
            }
            if (count($hidden) > 0)
            {
              $ad['hiddenFrames'] = array_values(array_unique($hidden));
            }
          }
          // The outside of the logo, the white under it follows it (without it the white is the whole picture)
          $outline = isset($inputAd['outline']) ? mapExportValidAdOutline((array) $inputAd['outline']) : null;
          if (!is_null($outline))
          {
            $ad['outline'] = $outline;
          }
          $ads[] = $ad;
        }
      }
      // The holes in the frames (frame id => polygons, corners in mm from the upper left corner of the paper)
      $frameCuts = array();
      if (isset($inputPage['frameCuts']) && !is_null($inputPage['frameCuts']))
      {
        $inputCuts = (array) $inputPage['frameCuts'];
        if (count($inputCuts) > 20)
        {
          return null;
        }
        foreach ($inputCuts as $frameId => $polygons)
        {
          $frameId = strval($frameId);
          if ($frameId == '' || preg_match('/[^a-zA-Z0-9_]/', $frameId) || !is_array($polygons) || count($polygons) > 20)
          {
            return null;
          }
          foreach ($polygons as $polygon)
          {
            $points = mapExportValidMmPolygon($polygon);
            if (is_null($points))
            {
              return null;
            }
            $frameCuts[$frameId][] = $points;
          }
        }
      }
      // The page turned (portrait or landscape), else the orientation of the layout
      $pageOrientation = isset($inputPage['orientation']) ? $inputPage['orientation'] : $orientation;
      if (!in_array($pageOrientation, $cMAP_EXPORT_ORIENTATIONS, true))
      {
        return null;
      }
      $parts[$part] = true;
      $page = array('part' => $part, 'orientation' => $pageOrientation, 'x' => round(floatval($inputPage['x']), 2),
                    'y' => round(floatval($inputPage['y']), 2), 'description' => $description, 'ads' => $ads);
      if (count($frameCuts) > 0)
      {
        // An object in the JSON (frame id => polygons)
        $page['frameCuts'] = $frameCuts;
      }
      $pages[] = $page;
    }
    if (count($parts) != $iPartCount)
    {
      return null;
    }
    $layouts[] = array('scale' => $scale, 'paper' => $paper, 'orientation' => $orientation, 'pages' => $pages);
  }
  return $layouts;
}

// The scales a course can be sold in: the scales of the server and the scale of the training package
function mapExportPackageScales($iPackage)
{
  $scales = mapExportSetting('cMAP_EXPORT_SCALES', array(10000));
  if (!in_array($iPackage['scale'], $scales, true))
  {
    $scales[] = $iPackage['scale'];
  }
  return $scales;
}

// The SVG of a part of an OCAD course from the browser, null when it has something else than the elements and the
// attributes that the course has (g, path, circle, text, clip paths), so it can be shown and drawn in the PDF
function mapExportValidCourseSvg($iSvg)
{
  if (!is_string($iSvg) || $iSvg == '' || strlen($iSvg) > 4000000)
  {
    return null;
  }
  $document = new DOMDocument();
  $previous = libxml_use_internal_errors(true);
  $loaded = $document->loadXML('<svg xmlns="http://www.w3.org/2000/svg">' . $iSvg . '</svg>', LIBXML_NONET);
  libxml_clear_errors();
  libxml_use_internal_errors($previous);
  if (!$loaded)
  {
    return null;
  }
  $elements = array('g', 'path', 'circle', 'text', 'defs', 'clipPath');
  // data-p: what of a relay course it is (a control, leg or number, see mapExportRelaySvg), transform: a row of a control
  // description put together
  // data-o: where the colour is printed (white, lower, upper or number, see mapExportCourseLayers)
  $attributes = array('d', 'cx', 'cy', 'r', 'x', 'y', 'id', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
                      'stroke-dasharray', 'fill-rule', 'opacity', 'clip-path', 'font-family', 'font-size', 'font-weight', 'text-anchor',
                      'style', 'data-p', 'transform', 'data-o');
  $valid = function ($iElement) use (&$valid, $elements, $attributes) {
    foreach ($iElement->childNodes as $child)
    {
      if ($child->nodeType == XML_TEXT_NODE)
      {
        if ($iElement->localName != 'text' && trim($child->nodeValue) != '')
        {
          return false;
        }
        continue;
      }
      if ($child->nodeType != XML_ELEMENT_NODE || !in_array($child->localName, $elements, true))
      {
        return false;
      }
      foreach ($child->attributes as $attribute)
      {
        if (!in_array($attribute->name, $attributes, true) ||
            ($attribute->name == 'style' && $attribute->value != 'mix-blend-mode:multiply') ||
            ($attribute->name == 'clip-path' && !preg_match('/^url\(#[A-Za-z0-9_-]+\)$/', $attribute->value)) ||
            ($attribute->name == 'data-p' && !preg_match('/^[A-Za-z0-9_.:>-]{1,200}$/', $attribute->value)) ||
            ($attribute->name == 'data-o' && !in_array($attribute->value, array('white', 'lower', 'upper', 'number'), true)) ||
            ($attribute->name == 'transform' && !preg_match('/^translate\(-?[0-9.]+ -?[0-9.]+\)$/', $attribute->value)) ||
            preg_match('/url\(|javascript|expression/i', $attribute->name == 'clip-path' ? '' : $attribute->value))
        {
          return false;
        }
      }
      if (!$valid($child))
      {
        return false;
      }
    }
    return true;
  };
  return $valid($document->documentElement) ? $iSvg : null;
}

// The key of a start, control, finish or marked route of a relay course ("c:38")
define('MAP_EXPORT_RELAY_TOKEN', '[scfm]:[A-Za-z0-9_.-]{1,40}');

// The nodes of a relay course (see relay.ts): a start, control, finish or marked route ("c:38"), "x" a map exchange (only
// outside the forks), a fork array('v' => the variants, each nodes) or the parts some legs run array('b' => array(array('l'
// => the legs, 'n' => nodes))). Null when something is wrong.
function mapExportValidRelayNodes($iNodes, $iDepth, &$ioCount)
{
  if (!is_array($iNodes) || $iDepth > 20)
  {
    return null;
  }
  $nodes = array();
  foreach ($iNodes as $node)
  {
    if (++$ioCount > 5000)
    {
      return null;
    }
    if (is_string($node))
    {
      if (!preg_match('/^' . MAP_EXPORT_RELAY_TOKEN . '$/', $node) && !($node == 'x' && $iDepth == 0))
      {
        return null;
      }
      $nodes[] = $node;
    }
    elseif (is_array($node) && isset($node['v']) && is_array($node['v']) && count($node['v']) <= 26)
    {
      $variants = array();
      foreach ($node['v'] as $variant)
      {
        $valid = mapExportValidRelayNodes($variant, $iDepth + 1, $ioCount);
        if (is_null($valid))
        {
          return null;
        }
        $variants[] = $valid;
      }
      $nodes[] = array('v' => $variants);
    }
    elseif (is_array($node) && isset($node['b']) && is_array($node['b']) && count($node['b']) <= 20)
    {
      $branches = array();
      foreach ($node['b'] as $branch)
      {
        if (!is_array($branch) || !isset($branch['l'], $branch['n']) || !is_array($branch['l']) || count($branch['l']) == 0 ||
            count($branch['l']) > 20)
        {
          return null;
        }
        $legs = array();
        foreach ($branch['l'] as $leg)
        {
          if (!is_numeric($leg) || $leg < 1 || $leg > 20)
          {
            return null;
          }
          $legs[] = intval($leg);
        }
        $valid = mapExportValidRelayNodes($branch['n'], $iDepth + 1, $ioCount);
        if (is_null($valid))
        {
          return null;
        }
        $branches[] = array('l' => $legs, 'n' => $valid);
      }
      $nodes[] = array('b' => $branches);
    }
    else
    {
      return null;
    }
  }
  return $nodes;
}

// A relay course of OCAD from the browser (IRelayCourse in relay.ts): the legs and the nodes, the rows of the control
// description without what changes (each its SVG in row 0), the sizes of the texts and lines, the meters between the
// points and of the marked routes. Null when something is wrong, or the parts (map exchanges) aren't $iPartCount.
function mapExportValidRelay($iRelay, $iPartCount)
{
  $relay = json_decode(json_encode($iRelay), true);
  if (!is_array($relay) || !isset($relay['legs'], $relay['nodes'], $relay['description'], $relay['dist'], $relay['marked']) ||
      !is_numeric($relay['legs']) || $relay['legs'] < 1 || $relay['legs'] > 20 || !is_array($relay['dist']) || !is_array($relay['marked']))
  {
    return null;
  }
  $count = 0;
  $nodes = mapExportValidRelayNodes($relay['nodes'], 0, $count);
  if (is_null($nodes) || count(array_keys($nodes, 'x', true)) + 1 != $iPartCount)
  {
    return null;
  }
  $d = $relay['description'];
  if (!is_array($d) || !isset($d['rows'], $d['number'], $d['length'], $d['header'], $d['thick'], $d['thin']) || !is_array($d['rows']) ||
      count($d['rows']) > 2000)
  {
    return null;
  }
  $rows = array();
  foreach ($d['rows'] as $key => $svg)
  {
    $valid = is_string($svg) && $svg == '' ? '' : mapExportValidCourseSvg($svg);
    if (!preg_match('/^(title|course|exchange|dashes|' . MAP_EXPORT_RELAY_TOKEN . ')$/', $key) || is_null($valid))
    {
      return null;
    }
    $rows[$key] = $valid;
  }
  $description = array('rows' => $rows);
  foreach (array('number', 'length', 'header') as $name)
  {
    $style = $d[$name];
    if (!is_array($style) || count($style) != 2 || !is_numeric($style[0]) || $style[0] <= 0 || $style[0] > 5)
    {
      return null;
    }
    $description[$name] = array(round(floatval($style[0]), 4), $style[1] === true);
  }
  foreach (array('thick', 'thin') as $name)
  {
    if (!is_numeric($d[$name]) || $d[$name] < 0 || $d[$name] > 1)
    {
      return null;
    }
    $description[$name] = round(floatval($d[$name]), 4);
  }
  $dist = array();
  foreach ($relay['dist'] as $key => $meters)
  {
    if (count($dist) >= 20000 || !preg_match('/^' . MAP_EXPORT_RELAY_TOKEN . '>' . MAP_EXPORT_RELAY_TOKEN . '$/', $key) || !is_numeric($meters) ||
        $meters < 0 || $meters > 1000000)
    {
      return null;
    }
    $dist[$key] = round(floatval($meters), 1);
  }
  $marked = array();
  foreach ($relay['marked'] as $key => $meters)
  {
    if (count($marked) >= 2000 || !preg_match('/^m:[A-Za-z0-9_.-]{1,40}$/', $key) || !is_numeric($meters) || $meters < 0 || $meters > 1000000)
    {
      return null;
    }
    $marked[$key] = round(floatval($meters), 1);
  }
  return array('legs' => intval($relay['legs']), 'nodes' => $nodes, 'description' => $description, 'dist' => $dist, 'marked' => $marked);
}

function mapExportRelayWalk($iNodes, $iLeg, $iCode, &$ioState)
{
  foreach ($iNodes as $node)
  {
    if (!$ioState['ok'])
    {
      return;
    }
    if (is_string($node))
    {
      if ($node == 'x')
      {
        $ioState['parts'][] = array();
      }
      else
      {
        $ioState['parts'][count($ioState['parts']) - 1][] = $node;
      }
    }
    elseif (isset($node['v']))
    {
      $index = $ioState['position'] < strlen($iCode) ? ord($iCode[$ioState['position']]) - 65 : -1;
      $ioState['position']++;
      if ($index < 0 || $index >= count($node['v']))
      {
        $ioState['ok'] = false;
        return;
      }
      mapExportRelayWalk($node['v'][$index], $iLeg, $iCode, $ioState);
    }
    elseif (isset($node['b']))
    {
      foreach ($node['b'] as $branch)
      {
        if (in_array($iLeg, $branch['l'], true))
        {
          mapExportRelayWalk($branch['n'], $iLeg, $iCode, $ioState);
          break;
        }
      }
    }
  }
}

// The tokens of the parts (split at the map exchanges) of the leg (1-) with the variant code ("ABC", a letter for each
// fork on the way of the leg), null when it doesn't fit. As relayPath in relay.ts.
function mapExportRelayPath($iRelay, $iLeg, $iCode)
{
  if (!is_string($iCode) || !preg_match('/^[A-Z]{0,60}$/', $iCode) || $iLeg < 1 || $iLeg > $iRelay['legs'])
  {
    return null;
  }
  $state = array('parts' => array(array()), 'position' => 0, 'ok' => true);
  mapExportRelayWalk($iRelay['nodes'], $iLeg, $iCode, $state);
  return $state['ok'] && $state['position'] == strlen($iCode) ? $state['parts'] : null;
}

// What of the course is drawn on the part of the map (the data-p of the SVG): each start with the point after it, the
// controls, the finish, the marked routes and the legs, and the numbers of each control of the part (numbered from the
// start over the map exchanges). As relayPathKeys in relay.ts.
function mapExportRelayPathKeys($iParts, $iPartIndex)
{
  $keep = array();
  $numbers = array();
  $number = 0;
  for ($i = 0; $i < $iPartIndex && $i < count($iParts); $i++)
  {
    foreach ($iParts[$i] as $token)
    {
      $number += $token[0] == 'c' ? 1 : 0;
    }
  }
  $part = isset($iParts[$iPartIndex]) ? $iParts[$iPartIndex] : array();
  $points = array_values(array_filter($part, function ($iToken) {
    return $iToken[0] != 'm';
  }));
  foreach ($part as $index => $token)
  {
    if ($token[0] == 's')
    {
      $at = array_search($token, $points, true);
      $keep[$token . '>' . ($at !== false && isset($points[$at + 1]) ? $points[$at + 1] : '')] = true;
    }
    else
    {
      $keep[$token] = true;
    }
    if ($index > 0 && $token[0] != 'm')
    {
      $keep['l:' . $part[$index - 1] . '>' . $token] = true;
    }
    if ($token[0] == 'c')
    {
      $number++;
      $numbers['n:' . substr($token, 2)][] = $number;
    }
  }
  return array($keep, $numbers);
}

// The SVG of a part of a relay course (all variants, each start, control, leg and number tagged with data-p) with only
// what is in $iKeep, the numbers of the controls written ($iNumbers: the tag of the number => the numbers)
function mapExportRelaySvg($iSvg, $iKeep, $iNumbers)
{
  $document = new DOMDocument();
  $previous = libxml_use_internal_errors(true);
  $loaded = $document->loadXML('<svg>' . $iSvg . '</svg>', LIBXML_NONET);
  libxml_clear_errors();
  libxml_use_internal_errors($previous);
  if (!$loaded)
  {
    return '';
  }
  $xpath = new DOMXPath($document);
  $remove = array();
  foreach ($xpath->query('//*[@data-p]') as $node)
  {
    $key = $node->getAttribute('data-p');
    $node->removeAttribute('data-p');
    if (substr($key, 0, 2) == 'n:')
    {
      if (!isset($iNumbers[$key]))
      {
        $remove[] = $node;
        continue;
      }
      foreach ($node->getElementsByTagName('text') as $text)
      {
        while (!is_null($text->firstChild))
        {
          $text->removeChild($text->firstChild);
        }
        $text->appendChild($document->createTextNode(implode('/', $iNumbers[$key])));
      }
    }
    elseif (!isset($iKeep[$key]))
    {
      $remove[] = $node;
    }
  }
  foreach ($remove as $node)
  {
    $node->parentNode->removeChild($node);
  }
  $svg = '';
  foreach ($document->documentElement->childNodes as $child)
  {
    $svg .= $document->saveXML($child);
  }
  return $svg;
}

// Meters on the ground along the points of the parts (straight from point to point, also over a map exchange)
function mapExportRelayPathLength($iRelay, $iParts)
{
  $points = array();
  foreach ($iParts as $part)
  {
    foreach ($part as $token)
    {
      if ($token[0] != 'm')
      {
        $points[] = $token;
      }
    }
  }
  $length = 0;
  for ($i = 1; $i < count($points); $i++)
  {
    $key = $points[$i - 1] . '>' . $points[$i];
    $length += isset($iRelay['dist'][$key]) ? $iRelay['dist'][$key] : 0;
  }
  return $length;
}

function mapExportRelayNumber($iValue, $iDecimals)
{
  $text = number_format(round($iValue, $iDecimals), $iDecimals, '.', '');
  $text = strpos($text, '.') === false ? $text : rtrim(rtrim($text, '0'), '.');
  return $text == '-0' ? '0' : $text;
}

// The control description of a part of a map of a relay course: "Lag 2, Str 3" (larger) and the variant code (smaller)
// first, then the rows of the part with the numbers and the lengths of the map: array('svg', 'rows'). As
// relayDescription in relay.ts.
function mapExportRelayDescription($iRelay, $iParts, $iPartIndex, $iTeam, $iLeg, $iCode)
{
  $d = $iRelay['description'];
  $columns = 8;
  $out = '';
  $horizontal = array();
  $index = 0;
  $row = function ($iKey) use ($d, &$out, &$index) {
    if (isset($d['rows'][$iKey]) && $d['rows'][$iKey] != '')
    {
      $out .= '<g transform="translate(0 ' . $index . ')">' . $d['rows'][$iKey] . '</g>';
    }
  };
  $text = function ($iStyle, $iValue, $iX, $iAnchor = 'middle', $iMaxWidth = INF) use (&$out, &$index) {
    if ($iValue === '')
    {
      return;
    }
    $size = $iStyle[0];
    $width = 0.55 * $size * strlen($iValue);
    if ($width > $iMaxWidth)
    {
      $size *= $iMaxWidth / $width;
    }
    $out .= sprintf('<text x="%s" y="%s" font-family="Arial, Helvetica, sans-serif" font-size="%s"%s%s fill="#000000">%s</text>',
                    mapExportRelayNumber($iX, 2), mapExportRelayNumber($index + 0.5 + 0.36 * $size, 2), mapExportRelayNumber($size, 3),
                    $iStyle[1] ? ' font-weight="bold"' : '', $iAnchor != 'start' ? ' text-anchor="' . $iAnchor . '"' : '',
                    mapExportXml($iValue));
  };
  $meters = function ($iLength) {
    return intval(round($iLength / 10) * 10) . ' m';
  };
  // The team and the leg larger, the variant smaller
  $text(array($d['header'][0] * 1.15, true), 'Lag ' . $iTeam . ', Str ' . $iLeg, ($columns - 2) / 2, 'middle', $columns - 2.4);
  $text(array($d['length'][0] * 0.75, false), $iCode, $columns - 1, 'middle', 1.8);
  $horizontal[] = array(++$index, false);
  if (isset($d['rows']['title']))
  {
    $row('title');
    $horizontal[] = array(++$index, false);
  }
  $length = mapExportRelayPathLength($iRelay, $iParts);
  $row('course');
  $text($d['length'], $length > 0 ? number_format($length / 1000, 1, ',', '') . ' km' : '', 4.5, 'middle', 2.8);
  $horizontal[] = array(++$index, true);
  $controlNumber = 0;
  for ($i = 0; $i < $iPartIndex && $i < count($iParts); $i++)
  {
    foreach ($iParts[$i] as $token)
    {
      $controlNumber += $token[0] == 'c' ? 1 : 0;
    }
  }
  $controlsInGroup = 0;
  $part = isset($iParts[$iPartIndex]) ? $iParts[$iPartIndex] : array();
  foreach ($part as $i => $token)
  {
    $kind = $token[0];
    $nextKind = isset($part[$i + 1]) ? $part[$i + 1][0] : '';
    if ($kind == 's' || $kind == 'c')
    {
      $row($token);
      if ($kind == 'c')
      {
        $controlNumber++;
        $controlsInGroup++;
        $text($d['number'], strval($controlNumber), 0.5, 'middle', 0.9);
      }
      $horizontal[] = array(++$index, $kind == 'c' && $controlsInGroup % 3 == 0);
    }
    elseif ($kind == 'm' && $nextKind != 'f')
    {
      $row($token);
      $horizontal[] = array(++$index, false);
    }
    elseif ($kind == 'f')
    {
      $before = $i > 0 ? $part[$i - 1] : null;
      $marked = !is_null($before) && $before[0] == 'm';
      $last = null;
      for ($j = $i - 1; $j >= 0 && is_null($last); $j--)
      {
        $last = $part[$j][0] != 'm' ? $part[$j] : null;
      }
      $row($token);
      if ($marked)
      {
        $row('dashes');
        $finishLength = isset($iRelay['marked'][$before]) ? $iRelay['marked'][$before] : 0;
      }
      else
      {
        $key = is_null($last) ? '' : $last . '>' . $token;
        $finishLength = isset($iRelay['dist'][$key]) ? $iRelay['dist'][$key] : 0;
      }
      $text($d['length'], $meters($finishLength), $columns / 2);
      $horizontal[] = array(++$index, false);
    }
  }
  if ($iPartIndex < count($iParts) - 1)
  {
    $row('exchange');
    $horizontal[] = array(++$index, false);
  }
  $line = function ($iWidth, $iX0, $iY0, $iX1, $iY1) use (&$out) {
    $out .= sprintf('<path fill="none" stroke="#000000" stroke-width="%s" d="M%s %sL%s %s"/>', mapExportRelayNumber($iWidth, 3),
                    mapExportRelayNumber($iX0, 2), mapExportRelayNumber($iY0, 2), mapExportRelayNumber($iX1, 2),
                    mapExportRelayNumber($iY1, 2));
  };
  foreach (array_slice($horizontal, 0, -1) as $line_)
  {
    $line($line_[1] ? $d['thick'] : $d['thin'], 0, $line_[0], $columns, $line_[0]);
  }
  $half = $d['thick'] / 2;
  $line($d['thick'], -$half, 0, $columns + $half, 0);
  $line($d['thick'], -$half, $index, $columns + $half, $index);
  $line($d['thick'], 0, 0, 0, $index);
  $line($d['thick'], $columns, 0, $columns, $index);
  return array('svg' => '<path fill="#ffffff" d="M0 0H' . $columns . 'V' . $index . 'H0Z"/><g style="mix-blend-mode:multiply">' . $out . '</g>',
               'rows' => $index);
}

// The map of a relay course on the page (a page of an item with teams and legs): array('parts', 'team', 'leg', 'code'),
// null when the page isn't one (or the course is changed so the variant isn't there any more)
function mapExportPageRelay($iCourse, $iPage)
{
  if (!isset($iPage['relay']) || is_null($iCourse) || is_null($iCourse['svg']) || !isset($iCourse['svg']['relay']))
  {
    return null;
  }
  list($team, $leg, $code) = $iPage['relay'];
  $parts = mapExportRelayPath($iCourse['svg']['relay'], $leg, $code);
  return is_null($parts) ? null : array('parts' => $parts, 'team' => $team, 'leg' => $leg, 'code' => $code);
}

// The maps of a relay course the buyer has chosen (input: maps, each array(team, leg, code)): a list of array(team, leg,
// code), or an error (a string)
function mapExportValidRelayMaps($iInput, $iRelay)
{
  global $cMAP_EXPORT_MAX_COPIES;
  $maps = is_object($iInput) && isset($iInput->maps) && is_array($iInput->maps) ? $iInput->maps : null;
  if (is_null($maps) || count($maps) == 0)
  {
    return 'Välj lag och sträckor av stafetten.';
  }
  if (count($maps) > $cMAP_EXPORT_MAX_COPIES)
  {
    return 'Högst ' . $cMAP_EXPORT_MAX_COPIES . ' kartor (lag × sträckor).';
  }
  $valid = array();
  foreach ($maps as $map)
  {
    if (!is_array($map) || count($map) != 3 || !is_numeric($map[0]) || $map[0] < 1 || $map[0] > 9999 || !is_numeric($map[1]) ||
        !is_string($map[2]) || is_null(mapExportRelayPath($iRelay, intval($map[1]), $map[2])))
    {
      return 'Lagen och sträckorna av stafetten kunde inte läsas, ladda om sidan.';
    }
    $valid[] = array(intval($map[0]), intval($map[1]), $map[2]);
  }
  return $valid;
}

// "lag 9–16, sträcka 1 och 3"
function mapExportRelayText($iMaps)
{
  $teams = array_values(array_unique(array_column($iMaps, 0)));
  $legs = array_values(array_unique(array_column($iMaps, 1)));
  sort($teams);
  sort($legs);
  $teamText = count($teams) == 1 ? 'lag ' . $teams[0]
    : ($teams[count($teams) - 1] - $teams[0] + 1 == count($teams) ? 'lag ' . $teams[0] . '–' . $teams[count($teams) - 1] : 'lag ' . implode(', ', $teams));
  $legText = count($legs) == 1 ? 'sträcka ' . $legs[0]
    : 'sträcka ' . implode(', ', array_slice($legs, 0, -1)) . ' och ' . $legs[count($legs) - 1];
  return $teamText . ', ' . $legText;
}

// The pieces of the course PNG for the PDF (from the database), as a function for mapExportCompositeCourse
function mapExportCourseChunks($iCourse)
{
  if (is_null($iCourse) || $iCourse['sourceType'] != 'PNG' || is_null($iCourse['image']))
  {
    return null;
  }
  $image = $iCourse['image'];
  return function ($iLeft, $iTop, $iRight, $iBottom) use ($iCourse, $image) {
    $ps = $image['pixelSize'];
    $x0 = intval(floor(($iLeft - $image['left']) / $ps));
    $x1 = intval(ceil(($iRight - $image['left']) / $ps));
    $y0 = intval(floor(($image['top'] - $iTop) / $ps));
    $y1 = intval(ceil(($image['top'] - $iBottom) / $ps));
    if ($x1 <= 0 || $y1 <= 0 || $x0 >= $image['width'] || $y0 >= $image['height'])
    {
      return array();
    }
    $sources = array();
    // The image of a piece is read only when the piece isn't resampled already
    $result = sqlQueryOrError(sprintf("SELECT X0, Y0, WIDTH, HEIGHT FROM MAP_PACKAGE_COURSE_IMAGES WHERE COURSE_ID = %d " .
                                      "AND X0 < %d AND X0 + WIDTH > %d AND Y0 < %d AND Y0 + HEIGHT > %d",
                                      $iCourse['courseId'], $x1, $x0, $y1, $y0));
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $chunkX = intval($row['X0']);
      $chunkY = intval($row['Y0']);
      $courseId = $iCourse['courseId'];
      $sources[] = array(
        'key' => 'course' . $courseId . ':' . $chunkX . ',' . $chunkY,
        'left' => $image['left'] + $chunkX * $ps,
        'top' => $image['top'] - $chunkY * $ps,
        'pixelSize' => $ps,
        'width' => intval($row['WIDTH']),
        'height' => intval($row['HEIGHT']),
        'load' => function () use ($courseId, $chunkX, $chunkY) {
          $chunk = sqlFirstRow(sprintf("SELECT IMAGE FROM MAP_PACKAGE_COURSE_IMAGES WHERE COURSE_ID = %d AND X0 = %d AND Y0 = %d",
                                       $courseId, $chunkX, $chunkY));
          return is_null($chunk) ? false : @imagecreatefromstring($chunk['IMAGE']);
        }
      );
    }
    \db\mysql_free_result($result);
    return $sources;
  };
}

// The small image of the course PNG for the preview
function mapExportCourseOverview($iCourse)
{
  if (is_null($iCourse) || $iCourse['sourceType'] != 'PNG' || is_null($iCourse['image']))
  {
    return null;
  }
  $image = $iCourse['image'];
  return function ($iLeft, $iTop, $iRight, $iBottom) use ($iCourse, $image) {
    $row = sqlFirstRow(sprintf("SELECT OVERVIEW FROM MAP_PACKAGE_COURSES WHERE COURSE_ID = %d", $iCourse['courseId']));
    $gd = is_null($row) || is_null($row['OVERVIEW']) ? false : @imagecreatefromstring($row['OVERVIEW']);
    if ($gd === false)
    {
      return array();
    }
    return array(array('key' => 'overview' . $iCourse['courseId'], 'left' => $image['left'], 'top' => $image['top'],
                       'pixelSize' => $image['pixelSize'] * $image['width'] / imagesx($gd), 'width' => imagesx($gd), 'height' => imagesy($gd),
                       'image' => $gd));
  };
}

// ##########################################################
// # The page                                                 #
// ##########################################################

// The logo of the frame (cMAP_EXPORT_LOGO_FILE, PNG or JPEG) as a data url, null when there is none
function mapExportLogo()
{
  static $logo = false;
  if ($logo !== false)
  {
    return $logo;
  }
  $logo = null;
  $file = mapExportSetting('cMAP_EXPORT_LOGO_FILE', '');
  if ($file != '' && is_file($file))
  {
    $data = file_get_contents($file);
    $size = $data === false ? false : @getimagesizefromstring($data);
    if ($size !== false && in_array($size['mime'], array('image/png', 'image/jpeg'), true))
    {
      $logo = array('dataUrl' => 'data:' . $size['mime'] . ';base64,' . base64_encode($data), 'width' => $size[0], 'height' => $size[1]);
    }
  }
  return $logo;
}

function mapExportQualityName($iQuality)
{
  return $iQuality == 'GOOD' ? 'Hög kvalitet' : 'Normal kvalitet';
}

function mapExportMoney($iAmount)
{
  return number_format($iAmount, $iAmount == round($iAmount) ? 0 : 2, ',', ' ') . ' kr';
}

// The copyright of the page: the club with the years the maps on it are drawn (pageYears of the order, the newest
// where the areas overlap), and OpenStreetMap when it fills some of the page
function mapExportAttribution($iOrder, $iPageIndex, $iOsmUsed)
{
  $lines = array();
  $p = $iOrder['parameters'];
  $years = isset($p['pageYears']) && is_array($p['pageYears']) && isset($p['pageYears'][$iPageIndex]) ? $p['pageYears'][$iPageIndex] : null;
  $club = mapExportClubName();
  if (is_array($years) && count($years) == 2 && $club != '')
  {
    $lines[] = '© ' . $club . ' ' . mapExportYearsText($years);
  }
  if ($iOsmUsed)
  {
    $lines[] = MAP_EXPORT_OSM_ATTRIBUTION;
  }
  return $lines;
}

// The copyright at the bottom right of the map in 9 pt, 10 mm between the lines (the last one at the right), each on
// its own little white so it is read on any map. A frame moves it with attributionRight and attributionBottom in its layout
// (mm on the page), e.g. above what the frame draws over the map.
define('MAP_EXPORT_ATTRIBUTION_SIZE', 9 * 25.4 / 72);
define('MAP_EXPORT_ATTRIBUTION_GAP', 10);
define('MAP_EXPORT_ATTRIBUTION_PAD', 0.8);

// Where the copyright ends (right, bottom), mm on the page
function mapExportAttributionCorner($iLayout)
{
  return array(isset($iLayout['attributionRight']) ? $iLayout['attributionRight'] : $iLayout['mapX'] + $iLayout['mapWidth'] - 1,
               isset($iLayout['attributionBottom']) ? $iLayout['attributionBottom'] : $iLayout['mapY'] + $iLayout['mapHeight'] - 1);
}

// The rectangle (left, top, right, bottom, mm on the page) of the copyright with the lines
function mapExportAttributionRect($iLayout, $iLines)
{
  $size = MAP_EXPORT_ATTRIBUTION_SIZE;
  $pad = MAP_EXPORT_ATTRIBUTION_PAD;
  list($right, $bottom) = mapExportAttributionCorner($iLayout);
  $total = MAP_EXPORT_ATTRIBUTION_GAP * (count($iLines) - 1);
  foreach ($iLines as $line)
  {
    $total += mapExportTextWidth($line, $size, false);
  }
  $baseline = $bottom - $pad - 0.22 * $size;
  return array($right - 2 * $pad - $total, $baseline - 0.78 * $size - $pad, $right, $baseline + 0.22 * $size + $pad);
}

// What the control description of a course must not cover on the map of the layout: what the frame draws over the map
// and the copyright (the club with two years and OpenStreetMap, the longest it gets), rectangles (left, top, right,
// bottom) in mm from the upper left corner of the map
function mapExportDescriptionReserved($iLayout)
{
  $rects = isset($iLayout['overMap']) && is_array($iLayout['overMap']) ? $iLayout['overMap'] : array();
  $rects[] = mapExportAttributionRect($iLayout, mapExportLongestAttribution());
  $reserved = array();
  foreach ($rects as $rect)
  {
    $left = max(0, $rect[0] - $iLayout['mapX']);
    $top = max(0, $rect[1] - $iLayout['mapY']);
    $right = min($iLayout['mapWidth'], $rect[2] - $iLayout['mapX']);
    $bottom = min($iLayout['mapHeight'], $rect[3] - $iLayout['mapY']);
    if ($left < $right && $top < $bottom)
    {
      $reserved[] = array_map(function ($iValue) {
        return round($iValue, 2);
      }, array($left, $top, $right, $bottom));
    }
  }
  return $reserved;
}

// The longest copyright a page gets: the club with two years and OpenStreetMap
function mapExportLongestAttribution()
{
  $lines = array(MAP_EXPORT_OSM_ATTRIBUTION);
  $club = mapExportClubName();
  if ($club != '')
  {
    array_unshift($lines, '© ' . $club . ' 2000–' . date('Y'));
  }
  return $lines;
}

// The frame of a page without the map (transparent where the map is) and with the longest copyright, so that the admin
// sees the pages of a course in each frame of the club. The page is $iPageIndex (0-) of $iPageCount. Null when the
// frame, paper or orientation is wrong.
function mapExportFrameOverlaySvg($iFrameId, $iPaper, $iOrientation, $iScale, $iTitle, $iSubtitle, $iPageIndex, $iPageCount)
{
  global $cMAP_EXPORT_PAPERS, $cMAP_EXPORT_ORIENTATIONS;
  if (!mapExportFrameExists($iFrameId) || !in_array($iPaper, $cMAP_EXPORT_PAPERS, true) ||
      !in_array($iOrientation, $cMAP_EXPORT_ORIENTATIONS, true))
  {
    return null;
  }
  $layout = mapExportFrameLayout($iPaper, $iOrientation, $iFrameId);
  $pageCount = max(1, min(99, $iPageCount));
  $pageIndex = max(0, min($pageCount - 1, $iPageIndex));
  $copyright = mapExportSetting('cMAP_EXPORT_COPYRIGHT', '');
  $info = array(
    'title' => $iTitle != '' ? $iTitle : mapExportSetting('cMAP_EXPORT_TITLE', 'Orienteringskarta'),
    'subtitle' => $iSubtitle,
    'scale' => max(1000, min(100000, $iScale)),
    'pageIndex' => $pageIndex,
    'pageCount' => $pageCount,
    'gridIndex' => $pageIndex,
    'cols' => $pageCount,
    'rows' => 1,
    'license' => array_values(array_filter(array('FÖRHANDSVISNING', $copyright), function ($iLine) {
      return $iLine != '';
    })),
    'payment' => 'FÖRHANDSVISNING',
    'paymentId' => '',
    'preview' => true,
    'copyright' => $copyright,
    'logo' => mapExportLogo()
  );
  // 8 pixels for each mm, sharp enough when the page fills the screen
  $w = $layout['pageWidth'];
  $h = $layout['pageHeight'];
  return sprintf('<svg xmlns="http://www.w3.org/2000/svg" width="%s" height="%s" viewBox="0 0 %s %s">', round($w * 8), round($h * 8),
                 mapExportSvgNumber($w), mapExportSvgNumber($h)) .
         mapExportFrameSvg($layout, $info) . mapExportAttributionSvg($layout, mapExportLongestAttribution()) . '</svg>';
}

function mapExportAttributionSvg($iLayout, $iLines)
{
  if (count($iLines) == 0)
  {
    return '';
  }
  $n = 'mapExportSvgNumber';
  $size = MAP_EXPORT_ATTRIBUTION_SIZE;
  $gap = MAP_EXPORT_ATTRIBUTION_GAP;
  $pad = MAP_EXPORT_ATTRIBUTION_PAD;
  list($right, $bottom) = mapExportAttributionCorner($iLayout);
  $widths = array();
  foreach ($iLines as $line)
  {
    $widths[] = mapExportTextWidth($line, $size, false);
  }
  $total = array_sum($widths) + $gap * (count($iLines) - 1);
  // From the top of the capital letters to the bottom of g and p
  $baseline = $bottom - $pad - 0.22 * $size;
  $svg = '';
  $x = $right - $pad - $total;
  foreach ($iLines as $index => $line)
  {
    // Each text on its own little white
    $svg .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" rx="0.6" fill="#ffffff" fill-opacity="0.8"/>', $n($x - $pad),
                    $n($baseline - 0.78 * $size - $pad), $n($widths[$index] + 2 * $pad), $n($size + 2 * $pad));
    $svg .= mapExportSvgText($x, $baseline, $line, $size, false, 'start', '#000000');
    $x += $widths[$index] + $gap;
  }
  return $svg;
}

// The texts of the frame
function mapExportFrameInfo($iOrder, $iPackage, $iCourse, $iPage, $iPreview)
{
  $p = $iOrder['parameters'];
  $title = $p['mapTitle'] != '' ? $p['mapTitle'] : (is_null($iPackage) ? mapExportSetting('cMAP_EXPORT_TITLE', 'Orienteringskarta') : $iPackage['title']);
  $subtitle = array();
  if (!is_null($iCourse))
  {
    $subtitle[] = $iCourse['name'];
    if ($iCourse['difficulty'] != '')
    {
      $subtitle[] = $iCourse['difficulty'];
    }
    if ($iCourse['length'] > 0)
    {
      $subtitle[] = number_format($iCourse['length'] / 1000, 1, ',', '') . ' km';
    }
    if ($iCourse['climb'] > 0)
    {
      $subtitle[] = $iCourse['climb'] . ' m stigning';
    }
  }
  elseif ($p['mapTitle'] != '' && !is_null($iPackage))
  {
    $subtitle[] = $iPackage['title'];
  }
  elseif (isset($p['trackIds']))
  {
    // The map with tracks: the track of the page (one track per page) with its centre, else the track centres
    $pageTracks = mapExportItemTracks($p, $iPage);
    if (count($pageTracks) == 1 && count($p['trackIds']) > 1)
    {
      $subtitle[] = $pageTracks[0]['name'];
    }
    $centers = mapExportTrackCenters($pageTracks);
    if ($centers != '')
    {
      $subtitle[] = $centers;
    }
  }
  if ($iPreview)
  {
    $license = array('FÖRHANDSVISNING (' . mapExportCopies($iOrder['copies']) . ')', mapExportQualityName($p['quality']) . ' · ' . $p['paper'],
                     mapExportSetting('cMAP_EXPORT_COPYRIGHT', ''));
  }
  else
  {
    $license = array(mapExportPaymentText($iOrder), 'Betalnings-ID ' . mapExportOrderCode($iOrder['orderId']),
                     mapExportSetting('cMAP_EXPORT_COPYRIGHT', ''));
  }
  return array(
    'title' => $title,
    'subtitle' => implode(' · ', $subtitle),
    'scale' => $p['scale'],
    // The page of the item, and its place in the grid of its part (a course with map exchanges has a grid for each part)
    // (the page of the map of a team on a leg of a relay)
    'pageIndex' => isset($iPage['mapPage']) ? $iPage['mapPage'] : $iPage['index'],
    'pageCount' => isset($iPage['pageCount']) ? $iPage['pageCount'] : $p['cols'] * $p['rows'],
    'gridIndex' => isset($iPage['gridIndex']) ? $iPage['gridIndex'] : $iPage['index'],
    'cols' => isset($iPage['cols']) ? $iPage['cols'] : $p['cols'],
    'rows' => isset($iPage['rows']) ? $iPage['rows'] : $p['rows'],
    'license' => array_values(array_filter($license, function ($iLine) {
      return $iLine != '';
    })),
    // What is paid ("Betald 2026-11-29 av 070-123 45 67, 110 SEK (3 kopior)"), and the payment id
    'payment' => $iPreview ? 'FÖRHANDSVISNING (' . mapExportCopies($iOrder['copies']) . ')' : mapExportPaymentText($iOrder),
    'paymentId' => $iPreview ? '' : mapExportOrderCode($iOrder['orderId']),
    'preview' => $iPreview,
    'copyright' => mapExportSetting('cMAP_EXPORT_COPYRIGHT', ''),
    'logo' => mapExportLogo()
  );
}

function mapExportCopies($iCopies)
{
  return $iCopies == 1 ? '1 kopia' : $iCopies . ' kopior';
}

// A Swedish mobile number from Swish (46701234567) as 070-123 45 67, other numbers as they are
function mapExportPhone($iAlias)
{
  $alias = preg_replace('/[^0-9]/', '', is_null($iAlias) ? '' : $iAlias);
  if (preg_match('/^46(7\d)(\d{3})(\d{2})(\d{2})$/', $alias, $match))
  {
    return '0' . $match[1] . '-' . $match[2] . ' ' . $match[3] . ' ' . $match[4];
  }
  return $alias;
}

// What is paid, in the frame: "Betald 2026-11-29 av 070-123 45 67, 110 SEK (3 kopior)"
function mapExportPaymentText($iOrder)
{
  $date = substr(is_null($iOrder['paidDate']) ? $iOrder['creDate'] : $iOrder['paidDate'], 0, 10);
  $copies = mapExportCopies($iOrder['copies']);
  if ($iOrder['status'] == 'ADMIN')
  {
    return 'Uttagen av administratör ' . $date . ' (' . $copies . ')';
  }
  if ($iOrder['status'] == 'FREE')
  {
    return 'Gratis ' . $date . ' (' . $copies . ')';
  }
  if ($iOrder['status'] != 'PAID' && isset($iOrder['paymentMethod']) && $iOrder['paymentMethod'] == 'INVOICE' && $iOrder['orderId'] > 0)
  {
    // Printed before the invoice is paid
    return 'Faktura ' . mapExportOrderCode($iOrder['orderId']) . ' ' . $date . ' (' . $copies . ')';
  }
  if ($iOrder['status'] != 'PAID')
  {
    return 'Ej betald (' . $copies . ')';
  }
  $phone = mapExportPhone(isset($iOrder['payerAlias']) ? $iOrder['payerAlias'] : null);
  $amount = number_format($iOrder['paidAmount'] > 0 ? $iOrder['paidAmount'] : $iOrder['amount'], 2, ',', ' ');
  $amount = substr($amount, -3) == ',00' ? substr($amount, 0, -3) : $amount;
  return 'Betald ' . $date . ($phone == '' ? '' : ' av ' . $phone) . ', ' . $amount . ' SEK (' . $copies . ')';
}

function mapExportOrderCode($iOrderId)
{
  return 'K' . intval($iOrderId);
}

// The SVG of a page: the map (as an image in the preview, drawn in strips in the PDF), the course, the frame and the
// copyright ($iOsmUsed: OpenStreetMap fills some of the page). The course in the order of the IOF (Map Specifications:
// Printing and Colour Definitions), a sprint course (1:4000 and 1:3000, mapExportIsSprint) as ISSprOM, else as ISOM:
//   the map, the white areas of the admin,
//   (forest) the white for the course overprint,
//   the lower purple (circles, lines, start, finish),
//   the colours of the map over the lower purple (black, in a forest course also the blue and brown line and point
//   symbols): in the PDF where <g data-pdf-insert="mapOver"/> is (mapExportDrawMap), not in the preview (one image),
//   (sprint) the white for the course overprint,
//   the upper purple, the advertisements, EJ BETALD, the frame, the control description,
//   the control numbers on top of everything (also over the frame next to the map).
// A course saved before (no roles in its SVG) is drawn over the whole map as before.
function mapExportPageSvg($iLayout, $iPage, $iMetersPerMm, $iOrder, $iPackage, $iCourse, $iMapImage, $iWatermark = '', $iOsmUsed = false)
{
  $w = $iLayout['pageWidth'];
  $h = $iLayout['pageHeight'];
  // A map of a team on a leg of a relay is printed once
  if (isset($iPage['relay']))
  {
    $iOrder['copies'] = 1;
  }
  $sprint = isset($iOrder['parameters']['scale']) && mapExportIsSprint($iOrder['parameters']['scale']);
  $margin = MAP_EXPORT_NUMBER_MARGIN_MM;
  $svg = sprintf('<svg xmlns="http://www.w3.org/2000/svg" width="%1$smm" height="%2$smm" viewBox="0 0 %1$s %2$s">', $w, $h);
  // The map and the course are also seen through the holes in the frame (turned as the rectangle, nonzero: one area)
  $holePaths = '';
  foreach (mapExportFrameHoles($iLayout, $iPage) as $hole)
  {
    $holePaths .= mapExportPolygonPath($hole, 0, 0);
  }
  $rectPath = function ($iX, $iY, $iWidth, $iHeight) {
    $n = 'mapExportSvgNumber';
    return sprintf('M%s %sH%sV%sH%sZ', $n($iX), $n($iY), $n($iX + $iWidth), $n($iY + $iHeight), $n($iX));
  };
  $svg .= sprintf('<defs><clipPath id="mapClip"><path d="%s%s"/></clipPath><clipPath id="numberClip"><path d="%s%s"/></clipPath></defs>',
                  $rectPath($iLayout['mapX'], $iLayout['mapY'], $iLayout['mapWidth'], $iLayout['mapHeight']), $holePaths,
                  $rectPath($iLayout['mapX'] - $margin, $iLayout['mapY'] - $margin, $iLayout['mapWidth'] + 2 * $margin,
                            $iLayout['mapHeight'] + 2 * $margin), $holePaths);
  if (!is_null($iMapImage))
  {
    $svg .= sprintf('<rect width="%s" height="%s" fill="#ffffff"/>', $w, $h);
    $svg .= sprintf('<image x="%s" y="%s" width="%s" height="%s" preserveAspectRatio="none" clip-path="url(#mapClip)" href="%s"/>',
                    mapExportSvgNumber($iMapImage['x']), mapExportSvgNumber($iMapImage['y']), mapExportSvgNumber($iMapImage['width']),
                    mapExportSvgNumber($iMapImage['height']), $iMapImage['dataUrl']);
  }
  $mapOver = '<g data-pdf-insert="mapOver"/>';
  if (!is_null($iCourse) && $iCourse['sourceType'] == 'SVG' && !is_null($iMapImage))
  {
    // Over the map image of the preview, under the course (in the PDF they clip the map away, see mapExportDrawMap)
    $svg .= mapExportCourseWhiteSvg($iLayout, $iPage, $iMetersPerMm, $iCourse);
  }
  $layers = array();
  if (!is_null($iCourse) && $iCourse['sourceType'] == 'XML')
  {
    $layers = mapExportCourseSvg($iLayout, $iPage, $iMetersPerMm, $iCourse, $iPackage['circleMm']);
  }
  elseif (!is_null($iCourse) && $iCourse['sourceType'] == 'SVG')
  {
    $layers = mapExportCourseLayers($iLayout, $iPage, $iMetersPerMm, $iCourse);
  }
  $layer = function ($iRole) use ($layers) {
    return isset($layers[$iRole]) ? $layers[$iRole] : '';
  };
  if (isset($layers['all']))
  {
    // Saved before the roles: the whole map, then the course over it
    $svg .= $mapOver . $layers['all'];
  }
  else
  {
    $svg .= ($sprint ? '' : $layer('white')) . $layer('lower') . $mapOver . ($sprint ? $layer('white') : '') . $layer('upper');
  }
  // The running and ski tracks over the map, the legend of the ones seen on the page over the frame
  $seenTracks = array();
  $svg .= mapExportTracksSvg($iLayout, $iPage, $iMetersPerMm, mapExportItemTracks($iOrder['parameters'], $iPage), $seenTracks);
  if (!is_null($iCourse) && $iCourse['sourceType'] == 'SVG')
  {
    // Over the map, under the frame (and under EJ BETALD)
    $svg .= mapExportCourseAdsSvg($iLayout, $iPage);
  }
  if ($iWatermark != '')
  {
    $svg .= mapExportWatermarkSvg($iLayout, $iWatermark);
  }
  $frameSvg = mapExportFrameSvg($iLayout, mapExportFrameInfo($iOrder, $iPackage, $iCourse, $iPage, !is_null($iMapImage)));
  // The holes the admin cut in this frame of the page: what is under the frame is seen there
  $frameId = isset($iLayout['frame']) ? $iLayout['frame'] : '';
  $holes = '';
  if (isset($iPage['frameCuts'][$frameId]) && is_array($iPage['frameCuts'][$frameId]))
  {
    foreach ($iPage['frameCuts'][$frameId] as $polygon)
    {
      $holes .= mapExportPolygonPath($polygon, 0, 0);
    }
  }
  $svg .= $holes == '' ? $frameSvg
    : sprintf('<defs><clipPath id="frameCuts"><path clip-rule="evenodd" d="M0 0H%1$sV%2$sH0Z%3$s"/></clipPath></defs>' .
              '<g clip-path="url(#frameCuts)">%4$s</g>', $w, $h, $holes, $frameSvg);
  if (!is_null($iCourse) && $iCourse['sourceType'] == 'SVG')
  {
    $svg .= mapExportCourseOverlaySvg($iLayout, $iPage, $iCourse);
  }
  if (count($seenTracks) > 0 && isset($iPage['description']) && is_array($iPage['description']))
  {
    $svg .= mapExportPlacedDescriptionSvg($iLayout, $iPage['description'], mapExportTrackLegend($seenTracks), true);
  }
  // The control numbers on top of everything
  $svg .= $layer('number');
  $svg .= mapExportAttributionSvg($iLayout, mapExportAttribution($iOrder, $iPage['index'], $iOsmUsed));
  return $svg . '</svg>';
}

// ##########################################################
// # Running and ski tracks                                   #
// ##########################################################

// The tracks of the club (MAP_TRACKS, saved in map/tracks) can be bought on the map without a course, at the price of
// the map (per page and paper). The buyer chooses the tracks, the web places the pages around them as the pages of a
// course (courseLayout.ts, a part for each track centre) with the legend in a corner of each page (where the control
// description of a course is). A track is drawn as on the map of the web: two lines in its colour, its symbol along
// it, the kilometres and the finish flag. The legend has the tracks seen on the page.

// The colour of a track without a colour in its symbol, as getFillColorFromSvg
define('MAP_EXPORT_TRACK_COLOR', '#aa00aa');
// Each of the two lines of a track (mm), and from the middle of the track to the middle of each line
define('MAP_EXPORT_TRACK_LINE_MM', 0.45);
define('MAP_EXPORT_TRACK_OFFSET_MM', 0.75);
// The symbol of a track (mm), this far apart along it
define('MAP_EXPORT_TRACK_SYMBOL_MM', 3.5);
define('MAP_EXPORT_TRACK_SYMBOL_STEP_MM', 50);
// The text of the kilometres (mm) and the line across the track at each kilometre
define('MAP_EXPORT_TRACK_KM_TEXT_MM', 2.2);
define('MAP_EXPORT_TRACK_KM_MARK_MM', 3);
// The finish flag (mm high)
define('MAP_EXPORT_TRACK_FINISH_MM', 5);
// At most this many tracks on a map
define('MAP_EXPORT_TRACK_MAX', 30);

// Is there the table MAP_TRACKS (a club without the tracks of the map has not)
function mapExportHasTracksTable()
{
  static $has = null;
  if (is_null($has))
  {
    $result = \db\mysql_query("SHOW TABLES LIKE 'MAP_TRACKS'");
    $has = $result !== false && \db\mysql_num_rows($result) > 0;
  }
  return $has;
}

// The colour of a track: the first fill of its symbol (#rrggbb), as getFillColorFromSvg in EditableMapTracksLayer.tsx
function mapExportTrackColor($iSymbolSvg)
{
  if (is_string($iSymbolSvg) && preg_match('/fill=["\']#([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?["\']/', $iSymbolSvg, $match))
  {
    return '#' . strtolower($match[1]);
  }
  if (is_string($iSymbolSvg) && preg_match('/fill=["\']#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])["\']/', $iSymbolSvg, $match))
  {
    return strtolower('#' . $match[1] . $match[1] . $match[2] . $match[2] . $match[3] . $match[3]);
  }
  return MAP_EXPORT_TRACK_COLOR;
}

// The distance on the ground (m) between two points (lng, lat), on the sphere of OpenLayers (getLength)
function mapExportGroundDistance($iLng1, $iLat1, $iLng2, $iLat2)
{
  $radius = 6371008.8;
  $lat1 = deg2rad($iLat1);
  $lat2 = deg2rad($iLat2);
  $a = pow(sin(($lat2 - $lat1) / 2), 2) + cos($lat1) * cos($lat2) * pow(sin(deg2rad($iLng2 - $iLng1) / 2), 2);
  return 2 * $radius * atan2(sqrt($a), sqrt(max(0, 1 - $a)));
}

// All tracks in their order (ORDER_BY): trackId, name, trackCenter, color, symbol (mapExportValidAdSvg, null when the
// symbol can't be drawn), symbolSvg (as saved, when it can be drawn), path (lng, lat), points (mercator), lengths (m on
// the ground from the start to each point) and length. Read once per request.
function mapExportLoadTracks()
{
  static $tracks = null;
  if (!is_null($tracks))
  {
    return $tracks;
  }
  $tracks = array();
  if (!mapExportHasTracksTable())
  {
    return $tracks;
  }
  $result = sqlQueryOrError("SELECT TRACK_ID, TRACK_NAME, TRACK_CENTER, ST_AsText(LINE) AS LINE_WKT, SYMBOL_SVG FROM MAP_TRACKS " .
                            "ORDER BY ORDER_BY ASC");
  while ($row = \db\mysql_fetch_assoc($result))
  {
    // LINESTRING(lng lat,lng lat,...) as jsonMapTracksQuery.php reads it
    $path = array();
    $points = array();
    $lengths = array();
    $length = 0;
    if (is_string($row['LINE_WKT']) && preg_match('/\(([^()]*)\)/', $row['LINE_WKT'], $match))
    {
      foreach (explode(',', $match[1]) as $pair)
      {
        $parts = preg_split('/\s+/', trim($pair));
        if (count($parts) < 2 || !is_numeric($parts[0]) || !is_numeric($parts[1]) || abs(floatval($parts[1])) > 85)
        {
          continue;
        }
        $lng = floatval($parts[0]);
        $lat = floatval($parts[1]);
        if (count($path) > 0)
        {
          $length += mapExportGroundDistance($path[count($path) - 1][0], $path[count($path) - 1][1], $lng, $lat);
        }
        $path[] = array($lng, $lat);
        $points[] = array(mapExportMercatorX($lng), mapExportMercatorY($lat));
        $lengths[] = $length;
      }
    }
    if (count($points) < 2)
    {
      continue;
    }
    $symbol = is_null($row['SYMBOL_SVG']) ? null : mapExportValidAdSvg($row['SYMBOL_SVG']);
    $tracks[] = array('trackId' => strval($row['TRACK_ID']), 'name' => is_null($row['TRACK_NAME']) ? '' : $row['TRACK_NAME'],
                      'trackCenter' => is_null($row['TRACK_CENTER']) ? '' : $row['TRACK_CENTER'],
                      'color' => mapExportTrackColor($row['SYMBOL_SVG']), 'symbol' => $symbol,
                      'symbolSvg' => is_null($symbol) ? null : $row['SYMBOL_SVG'], 'path' => $path, 'points' => $points,
                      'lengths' => $lengths, 'length' => $length);
  }
  \db\mysql_free_result($result);
  return $tracks;
}

// The tracks for the web (CONFIG): the line with 6 decimals (about 0.1 m)
function mapExportPublicTracks()
{
  return array_map(function ($iTrack) {
    return array('trackId' => $iTrack['trackId'], 'name' => $iTrack['name'], 'trackCenter' => $iTrack['trackCenter'],
                 'color' => $iTrack['color'], 'symbolSvg' => $iTrack['symbolSvg'], 'length' => round($iTrack['length']),
                 'path' => array_map(function ($iPoint) {
                   return array(round($iPoint[0], 6), round($iPoint[1], 6));
                 }, $iTrack['path']));
  }, mapExportLoadTracks());
}

// The chosen tracks (ids) in their order, an error text when something is wrong
function mapExportValidTracks($iTrackIds)
{
  if (!is_array($iTrackIds) || count($iTrackIds) == 0)
  {
    return 'Välj minst ett spår.';
  }
  $ids = array();
  foreach ($iTrackIds as $id)
  {
    if (!is_string($id) && !is_int($id))
    {
      return 'Välj minst ett spår.';
    }
    $ids[strval($id)] = true;
  }
  if (count($ids) > MAP_EXPORT_TRACK_MAX)
  {
    return 'Högst ' . MAP_EXPORT_TRACK_MAX . ' spår på en karta.';
  }
  $tracks = array_values(array_filter(mapExportLoadTracks(), function ($iTrack) use ($ids) {
    return isset($ids[$iTrack['trackId']]);
  }));
  if (count($tracks) != count($ids))
  {
    return count($ids) == 1 ? 'Spåret finns inte längre.' : 'Något av spåren finns inte längre.';
  }
  return $tracks;
}

// The pages the web placed around the tracks (part, orientation, x, y in mercator, legend: x, y, rowMm in mm from the
// upper left corner of the map, trackIds: the tracks of the page, all chosen tracks when it is missing), as the pages of
// a course layout (coursePages of mapExportItemPages). A part is the tracks on the same pages: all tracks together,
// each track centre, or each track (one track per page). Each part has at most the pages of the map, there are at most
// as many parts as tracks. An error text when something is wrong.
function mapExportValidTrackPages($iPages, $iTrackIds)
{
  global $cMAP_EXPORT_ORIENTATIONS;
  list($maxCols, $maxRows) = mapExportMaxGrid();
  $max = $maxCols * $maxRows;
  if (!is_array($iPages) || count($iPages) == 0)
  {
    return 'Sidorna runt spåren saknas.';
  }
  if (count($iPages) > $max * max(1, count($iTrackIds)))
  {
    return 'Spåren behöver för många sidor. Välj färre spår, en mindre skala eller ett större papper.';
  }
  $partPages = array();
  $extent = mapExportSetting('cMAP_EXPORT_EXTENT', null);
  $number = function ($iValue, $iMax) {
    return is_numeric($iValue) && is_finite(floatval($iValue)) && abs(floatval($iValue)) <= $iMax;
  };
  $pages = array();
  foreach ($iPages as $page)
  {
    if (!is_array($page) || !isset($page['x'], $page['y'], $page['orientation']) || !$number($page['x'], MAP_EXPORT_HALF_WORLD) ||
        !$number($page['y'], MAP_EXPORT_HALF_WORLD) || !in_array($page['orientation'], $cMAP_EXPORT_ORIENTATIONS, true))
    {
      return 'Sidorna runt spåren är fel.';
    }
    $lng = mapExportLng(floatval($page['x']));
    $lat = mapExportLat(floatval($page['y']));
    if (abs($lat) > 80 || (is_array($extent) && count($extent) == 4 &&
                           ($lng < $extent[0] || $lat < $extent[1] || $lng > $extent[2] || $lat > $extent[3])))
    {
      return 'Mitten av en sida är utanför kartan.';
    }
    $legend = null;
    if (isset($page['legend']) && is_array($page['legend']))
    {
      $place = $page['legend'];
      if (!isset($place['x'], $place['y'], $place['rowMm']) || !$number($place['x'], 1000) || !$number($place['y'], 1000) ||
          !$number($place['rowMm'], 100))
      {
        return 'Teckenförklaringen är fel placerad.';
      }
      $legend = array('x' => floatval($place['x']), 'y' => floatval($place['y']),
                      'rowMm' => max(1.5, min(12, floatval($place['rowMm']))));
    }
    // The tracks of the page, some of the chosen ones
    $pageTrackIds = $iTrackIds;
    if (isset($page['trackIds']))
    {
      if (!is_array($page['trackIds']) || count($page['trackIds']) == 0)
      {
        return 'Spåren på en sida är fel.';
      }
      $pageTrackIds = array();
      foreach ($page['trackIds'] as $id)
      {
        if ((!is_string($id) && !is_int($id)) || !in_array(strval($id), $iTrackIds, true))
        {
          return 'Spåren på en sida är fel.';
        }
        $pageTrackIds[] = strval($id);
      }
      $pageTrackIds = array_values(array_unique($pageTrackIds));
    }
    $part = isset($page['part']) && is_numeric($page['part']) ? max(0, intval($page['part'])) : 0;
    if ($part >= max(1, count($iTrackIds)))
    {
      return 'Sidorna runt spåren är fel.';
    }
    $partPages[$part] = (isset($partPages[$part]) ? $partPages[$part] : 0) + 1;
    if ($partPages[$part] > $max)
    {
      return 'Spåren behöver fler än ' . $max . ' sidor. Välj färre spår, en mindre skala eller ett större papper.';
    }
    $pages[] = array('part' => $part, 'orientation' => $page['orientation'], 'lng' => $lng, 'lat' => $lat, 'description' => $legend,
                     'ads' => array(), 'frameCuts' => array(), 'trackIds' => $pageTrackIds);
  }
  return $pages;
}

// The chosen tracks of an item (its parameters), or of a page of it (its trackIds), in their order. The ones that are
// removed since are left out.
function mapExportItemTracks($iParameters, $iPage = null)
{
  if (!isset($iParameters['trackIds']) || !is_array($iParameters['trackIds']) || count($iParameters['trackIds']) == 0)
  {
    return array();
  }
  $ids = array_flip(array_map('strval', !is_null($iPage) && isset($iPage['trackIds']) && is_array($iPage['trackIds'])
                                          ? $iPage['trackIds'] : $iParameters['trackIds']));
  return array_values(array_filter(mapExportLoadTracks(), function ($iTrack) use ($ids) {
    return isset($ids[$iTrack['trackId']]);
  }));
}

// The track centres of the tracks, each once, as one text
function mapExportTrackCenters($iTracks)
{
  $centers = array();
  foreach ($iTracks as $track)
  {
    if ($track['trackCenter'] != '' && !in_array($track['trackCenter'], $centers, true))
    {
      $centers[] = $track['trackCenter'];
    }
  }
  return implode(', ', $centers);
}

// The points of a line (mm) closer than $iMin to the one before left out (the last point is kept), with what each
// point is of the length on the ground
function mapExportThinLine($iPoints, $iLengths, $iMin)
{
  $points = array($iPoints[0]);
  $lengths = array($iLengths[0]);
  $last = count($iPoints) - 1;
  for ($i = 1; $i <= $last; $i++)
  {
    $previous = $points[count($points) - 1];
    if (hypot($iPoints[$i][0] - $previous[0], $iPoints[$i][1] - $previous[1]) < $iMin)
    {
      if ($i < $last)
      {
        continue;
      }
      // The last point instead of the one just before it
      if (count($points) > 1)
      {
        array_pop($points);
        array_pop($lengths);
      }
    }
    $points[] = $iPoints[$i];
    $lengths[] = $iLengths[$i];
  }
  return array($points, $lengths);
}

// The line moved sideways (mm, to the left in the direction of the line on the page, y down), mitred corners (bevelled
// where the mitre would be longer than twice the distance)
function mapExportOffsetLine($iPoints, $iDistance)
{
  $count = count($iPoints);
  $normals = array();
  for ($i = 0; $i < $count - 1; $i++)
  {
    $dx = $iPoints[$i + 1][0] - $iPoints[$i][0];
    $dy = $iPoints[$i + 1][1] - $iPoints[$i][1];
    $length = hypot($dx, $dy);
    $normals[] = $length < 1e-9 ? ($i > 0 ? $normals[$i - 1] : array(0, 0)) : array($dy / $length, -$dx / $length);
  }
  $line = array();
  for ($i = 0; $i < $count; $i++)
  {
    list($x, $y) = $iPoints[$i];
    if ($i == 0 || $i == $count - 1)
    {
      $normal = $normals[$i == 0 ? 0 : $count - 2];
      $line[] = array($x + $normal[0] * $iDistance, $y + $normal[1] * $iDistance);
      continue;
    }
    list($ax, $ay) = $normals[$i - 1];
    list($bx, $by) = $normals[$i];
    $mx = $ax + $bx;
    $my = $ay + $by;
    $m = hypot($mx, $my);
    $cos = $m < 1e-9 ? 0 : ($mx * $ax + $my * $ay) / $m;
    if ($cos < 0.5)
    {
      $line[] = array($x + $ax * $iDistance, $y + $ay * $iDistance);
      $line[] = array($x + $bx * $iDistance, $y + $by * $iDistance);
      continue;
    }
    $line[] = array($x + $mx / $m * $iDistance / $cos, $y + $my / $m * $iDistance / $cos);
  }
  return $line;
}

// The path of a line (mm)
function mapExportLinePath($iPoints)
{
  $n = 'mapExportSvgNumber';
  $d = '';
  foreach ($iPoints as $index => $point)
  {
    $d .= ($index == 0 ? 'M' : 'L') . $n($point[0]) . ' ' . $n($point[1]);
  }
  return $d;
}

// The place (mm) and the direction (radians, on the page) at a distance along the line (mm on the paper, $iAlong) or at
// a length on the ground ($iGround, with the lengths of the points)
function mapExportPointAlong($iPoints, $iAlong, $iLengths = null, $iGround = null)
{
  $walked = 0;
  $count = count($iPoints);
  for ($i = 0; $i < $count - 1; $i++)
  {
    list($ax, $ay) = $iPoints[$i];
    list($bx, $by) = $iPoints[$i + 1];
    $segment = hypot($bx - $ax, $by - $ay);
    if (is_null($iGround))
    {
      $inside = $walked + $segment >= $iAlong;
      $t = $segment > 0 ? ($iAlong - $walked) / $segment : 0;
    }
    else
    {
      $inside = $iLengths[$i + 1] >= $iGround;
      $span = $iLengths[$i + 1] - $iLengths[$i];
      $t = $span > 0 ? ($iGround - $iLengths[$i]) / $span : 0;
    }
    if ($inside)
    {
      $t = max(0, min(1, $t));
      return array($ax + ($bx - $ax) * $t, $ay + ($by - $ay) * $t, atan2($by - $ay, $bx - $ax));
    }
    $walked += $segment;
  }
  return null;
}

// The symbol of a track, the middle at x, y (mm), $iSize mm across its longer side
function mapExportTrackSymbolSvg($iSymbol, $iX, $iY, $iSize)
{
  $n = 'mapExportSvgNumber';
  $width = $iSize * $iSymbol['width'] / 1000;
  $height = $iSize * $iSymbol['height'] / 1000;
  return sprintf('<svg x="%s" y="%s" width="%s" height="%s" viewBox="%s" preserveAspectRatio="none">%s</svg>', $n($iX - $width / 2),
                 $n($iY - $height / 2), $n($width), $n($height), $iSymbol['viewBox'], $iSymbol['svg']);
}

// The finish flag of a track (as trackMarkings/finish.svg), the foot of the pole at x, y (mm), $iHeight mm high
function mapExportTrackFinishSvg($iX, $iY, $iHeight)
{
  $n = 'mapExportSvgNumber';
  $squares = '';
  foreach (array(array(2, 0), array(18, 0), array(10, 8), array(26, 8), array(2, 16), array(18, 16), array(34, 16), array(10, 24)) as $square)
  {
    $squares .= sprintf('<rect x="%d" y="%d" width="8" height="8"/>', $square[0], $square[1]);
  }
  // A clip of its own for each flag: an id can be in the SVG of the page once
  static $flags = 0;
  $flags++;
  return sprintf('<g transform="translate(%s %s) scale(%s)"><rect x="0" y="0" width="4" height="64" fill="#000000"/>' .
                 '<path d="M2 0L41 16L2 32Z" fill="#ffffff" stroke="#000000" stroke-width="1"/>' .
                 '<clipPath id="trackFinish%d"><path d="M2 0L41 16L2 32Z"/></clipPath>' .
                 '<g clip-path="url(#trackFinish%d)" fill="#000000">%s</g></g>',
                 $n($iX), $n($iY - $iHeight), $n($iHeight / 64), $flags, $flags, $squares);
}

// The tracks on the page (mm on the page), clipped to the map (and the holes in the frame): first the two lines of all
// tracks (the first track of the order on top, as on the web), then their symbols, kilometres and finish flags.
// $oSeen: the tracks seen on the map of the page, in their order.
function mapExportTracksSvg($iLayout, $iPage, $iMetersPerMm, $iTracks, &$oSeen)
{
  $n = 'mapExportSvgNumber';
  $oSeen = array();
  // What is seen of the map, with room for the symbols at its edge
  $pad = MAP_EXPORT_TRACK_FINISH_MM;
  $rect = array($iLayout['mapX'] - $pad, $iLayout['mapY'] - $pad, $iLayout['mapX'] + $iLayout['mapWidth'] + $pad,
                $iLayout['mapY'] + $iLayout['mapHeight'] + $pad);
  $mapRect = array($iLayout['mapX'], $iLayout['mapY'], $iLayout['mapX'] + $iLayout['mapWidth'], $iLayout['mapY'] + $iLayout['mapHeight']);
  $inside = function ($iX, $iY) use ($rect) {
    return $iX >= $rect[0] && $iX <= $rect[2] && $iY >= $rect[1] && $iY <= $rect[3];
  };
  $lines = array();
  $marks = array();
  foreach ($iTracks as $track)
  {
    $points = array();
    foreach ($track['points'] as $point)
    {
      $points[] = mapExportPageMm($iLayout, $iPage, $iMetersPerMm, $point[0], $point[1]);
    }
    $seen = false;
    for ($i = 0; $i < count($points) - 1 && !$seen; $i++)
    {
      $seen = mapExportSegmentHitsRect($points[$i][0], $points[$i][1], $points[$i + 1][0], $points[$i + 1][1], $mapRect);
    }
    if (!$seen)
    {
      continue;
    }
    $oSeen[] = $track;
    list($points, $lengths) = mapExportThinLine($points, $track['lengths'], 0.2);
    $color = $track['color'];
    $lines[] = sprintf('<g fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="round" stroke-linecap="round"><path d="%s"/><path d="%s"/></g>',
                       $color, $n(MAP_EXPORT_TRACK_LINE_MM), mapExportLinePath(mapExportOffsetLine($points, MAP_EXPORT_TRACK_OFFSET_MM)),
                       mapExportLinePath(mapExportOffsetLine($points, -MAP_EXPORT_TRACK_OFFSET_MM)));
    $mark = '';
    // The symbol along the track
    if (!is_null($track['symbol']))
    {
      $total = 0;
      for ($i = 0; $i < count($points) - 1; $i++)
      {
        $total += hypot($points[$i + 1][0] - $points[$i][0], $points[$i + 1][1] - $points[$i][1]);
      }
      for ($along = MAP_EXPORT_TRACK_SYMBOL_STEP_MM / 2; $along < $total; $along += MAP_EXPORT_TRACK_SYMBOL_STEP_MM)
      {
        $at = mapExportPointAlong($points, $along);
        if (!is_null($at) && $inside($at[0], $at[1]))
        {
          $mark .= mapExportTrackSymbolSvg($track['symbol'], $at[0], $at[1], MAP_EXPORT_TRACK_SYMBOL_MM);
        }
      }
    }
    // Each kilometre: a line across the track and the kilometres beside it (readable, not upside down) on white
    for ($km = 1; $km * 1000 < $track['length']; $km++)
    {
      $at = mapExportPointAlong($points, 0, $lengths, $km * 1000);
      if (is_null($at) || !$inside($at[0], $at[1]))
      {
        continue;
      }
      $degrees = rad2deg($at[2]);
      $text = $km . ' km';
      $textWidth = mapExportTextWidth($text, MAP_EXPORT_TRACK_KM_TEXT_MM, true);
      $textDegrees = $degrees > 90 ? $degrees - 180 : ($degrees < -90 ? $degrees + 180 : $degrees);
      $side = -(MAP_EXPORT_TRACK_KM_MARK_MM / 2 + 0.6 + MAP_EXPORT_TRACK_KM_TEXT_MM / 2);
      $mark .= sprintf('<g transform="translate(%s %s) rotate(%s)"><path d="M0 %sV%s" fill="none" stroke="%s" stroke-width="0.6"/></g>',
                       $n($at[0]), $n($at[1]), $n($degrees), $n(-MAP_EXPORT_TRACK_KM_MARK_MM / 2), $n(MAP_EXPORT_TRACK_KM_MARK_MM / 2), $color);
      $mark .= sprintf('<g transform="translate(%s %s) rotate(%s) translate(0 %s)"><rect x="%s" y="%s" width="%s" height="%s" ' .
                       'fill="#ffffff" fill-opacity="0.85"/><text x="0" y="%s" font-family="Helvetica, Arial, sans-serif" font-size="%s" font-weight="bold" text-anchor="middle" ' .
                       'fill="%s">%s</text></g>',
                       $n($at[0]), $n($at[1]), $n($textDegrees), $n($side), $n(-$textWidth / 2 - 0.3),
                       $n(-MAP_EXPORT_TRACK_KM_TEXT_MM * 0.55), $n($textWidth + 0.6), $n(MAP_EXPORT_TRACK_KM_TEXT_MM * 1.1),
                       $n(MAP_EXPORT_TRACK_KM_TEXT_MM * 0.36), $n(MAP_EXPORT_TRACK_KM_TEXT_MM), $color, mapExportXml($text));
    }
    $last = $points[count($points) - 1];
    if ($inside($last[0], $last[1]))
    {
      $mark .= mapExportTrackFinishSvg($last[0], $last[1], MAP_EXPORT_TRACK_FINISH_MM);
    }
    $marks[] = $mark;
  }
  if (count($lines) == 0)
  {
    return '';
  }
  return '<g clip-path="url(#mapClip)">' . implode('', array_reverse($lines)) . implode('', array_reverse($marks)) . '</g>';
}

// The legend of the tracks (a row each: the symbol, the two lines in the colour of the track, the name and the
// length), in rows as the control description (8 wide, a row 1 high), for mapExportPlacedDescriptionSvg
function mapExportTrackLegend($iTracks)
{
  $n = 'mapExportSvgNumber';
  $svg = '';
  $nameX = 3.1;
  $nameWidth = MAP_EXPORT_DESCRIPTION_COLUMNS - $nameX - 0.15;
  foreach (array_values($iTracks) as $row => $track)
  {
    $middle = $row + 0.5;
    if (!is_null($track['symbol']))
    {
      $svg .= mapExportTrackSymbolSvg($track['symbol'], 0.55, $middle, 0.7);
    }
    $svg .= sprintf('<g fill="none" stroke="%s" stroke-width="0.075" stroke-linecap="round"><path d="M1.2 %sH2.8"/><path d="M1.2 %sH2.8"/></g>',
                    $track['color'], $n($middle - 0.125), $n($middle + 0.125));
    $text = $track['name'] . ($track['length'] >= 50 ? ' ' . number_format($track['length'] / 1000, 1, ',', '') . ' km' : '');
    $size = min(0.42, $nameWidth / max(0.01, mapExportTextWidth($text, 1, false)));
    $svg .= sprintf('<text x="%s" y="%s" font-family="Helvetica, Arial, sans-serif" font-size="%s" fill="#000000">%s</text>',
                    $n($nameX), $n($middle + 0.35 * $size), $n($size),
                    mapExportXml($text));
  }
  // A thin frame around the rows
  $svg .= sprintf('<rect x="0" y="0" width="%d" height="%d" fill="none" stroke="#000000" stroke-width="0.04"/>',
                  MAP_EXPORT_DESCRIPTION_COLUMNS, count($iTracks));
  return array('svg' => $svg, 'rows' => count($iTracks));
}

// The legend of the tracks keeps this much (mm) from what the frame reserves and is a track when it is nearer
define('MAP_EXPORT_LEGEND_GAP_MM', 0.5);
define('MAP_EXPORT_LEGEND_TRACK_MM', 1.5);
// The legend is on the orienteering map when more than this share of it has the map
define('MAP_EXPORT_LEGEND_MAP_SHARE', 0.02);

// The distance (mm) from a point to a rectangle (left, top, right, bottom), 0 inside
function mapExportPointRectDistance($iX, $iY, $iRect)
{
  return hypot(max($iRect[0] - $iX, 0, $iX - $iRect[2]), max($iRect[1] - $iY, 0, $iY - $iRect[3]));
}

// The distance from a point to a segment
function mapExportPointSegmentDistance($iX, $iY, $iAx, $iAy, $iBx, $iBy)
{
  $dx = $iBx - $iAx;
  $dy = $iBy - $iAy;
  $length = $dx * $dx + $dy * $dy;
  $t = $length > 0 ? max(0, min(1, (($iX - $iAx) * $dx + ($iY - $iAy) * $dy) / $length)) : 0;
  return hypot($iX - $iAx - $t * $dx, $iY - $iAy - $t * $dy);
}

// The distance (mm) from a rectangle to the nearest line (points in mm), 0 when a line touches it, INF without lines
function mapExportRectLinesDistance($iRect, $iLines)
{
  $best = INF;
  foreach ($iLines as $points)
  {
    for ($i = 0; $i < count($points) - 1; $i++)
    {
      list($ax, $ay) = $points[$i];
      list($bx, $by) = $points[$i + 1];
      // Far from the rectangle: not nearer than the best
      if (min($ax, $bx) - $iRect[2] > $best || $iRect[0] - max($ax, $bx) > $best || min($ay, $by) - $iRect[3] > $best ||
          $iRect[1] - max($ay, $by) > $best)
      {
        continue;
      }
      if (mapExportSegmentHitsRect($ax, $ay, $bx, $by, $iRect))
      {
        return 0;
      }
      $best = min($best, mapExportPointRectDistance($ax, $ay, $iRect), mapExportPointRectDistance($bx, $by, $iRect),
                  mapExportPointSegmentDistance($iRect[0], $iRect[1], $ax, $ay, $bx, $by),
                  mapExportPointSegmentDistance($iRect[2], $iRect[1], $ax, $ay, $bx, $by),
                  mapExportPointSegmentDistance($iRect[0], $iRect[3], $ax, $ay, $bx, $by),
                  mapExportPointSegmentDistance($iRect[2], $iRect[3], $ax, $ay, $bx, $by));
    }
  }
  return $best;
}

// Is the orienteering map drawn at the point (mercator): the tile of the zoom level there isn't transparent. The tiles
// are kept for the request.
function mapExportHasMapAt($iLayerId, $iZoom, $iX, $iY)
{
  static $tiles = array();
  $resolution = mapExportResolution($iZoom);
  $px = ($iX + MAP_EXPORT_HALF_WORLD) / $resolution;
  $py = (MAP_EXPORT_HALF_WORLD - $iY) / $resolution;
  $tx = intval(floor($px / 256));
  $ty = intval(floor($py / 256));
  $count = intval(pow(2, $iZoom));
  if ($tx < 0 || $ty < 0 || $tx >= $count || $ty >= $count)
  {
    return false;
  }
  $key = $iLayerId . '/' . $iZoom . '/' . $tx . '/' . $ty;
  if (!array_key_exists($key, $tiles))
  {
    if (count($tiles) > 200)
    {
      foreach ($tiles as $tile)
      {
        if ($tile !== false)
        {
          mapExportImageDestroy($tile);
        }
      }
      $tiles = array();
    }
    $file = mapExportTileFile($iLayerId, $iZoom, $tx, $ty);
    $tile = $file != '' && is_file($file) ? @imagecreatefrompng($file) : false;
    if ($tile !== false && !imageistruecolor($tile))
    {
      imagepalettetotruecolor($tile);
    }
    $tiles[$key] = $tile;
  }
  $tile = $tiles[$key];
  if ($tile === false)
  {
    return false;
  }
  $x = min(imagesx($tile) - 1, max(0, intval(($px - $tx * 256) * imagesx($tile) / 256)));
  $y = min(imagesy($tile) - 1, max(0, intval(($py - $ty * 256) * imagesy($tile) / 256)));
  return ((imagecolorat($tile, $x, $y) >> 24) & 0x7F) < 100;
}

// How much (0-1) of the rectangle (mm from the upper left corner of the map of the page) has the orienteering map, at
// points about every 2 mm
function mapExportMapShare($iLayerId, $iZoom, $iPage, $iMetersPerMm, $iRect)
{
  $cols = max(2, (int) ceil(($iRect[2] - $iRect[0]) / 2));
  $rows = max(2, (int) ceil(($iRect[3] - $iRect[1]) / 2));
  $found = 0;
  for ($row = 0; $row < $rows; $row++)
  {
    $y = $iRect[1] + ($row + 0.5) * ($iRect[3] - $iRect[1]) / $rows;
    for ($col = 0; $col < $cols; $col++)
    {
      $x = $iRect[0] + ($col + 0.5) * ($iRect[2] - $iRect[0]) / $cols;
      if (mapExportHasMapAt($iLayerId, $iZoom, $iPage['left'] + $x * $iMetersPerMm, $iPage['top'] - $y * $iMetersPerMm))
      {
        $found++;
      }
    }
  }
  return $found / ($cols * $rows);
}

// The places of the legend (upper left corner, mm from the upper left corner of the map) in the corners of the map,
// w x h mm. Where the frame reserves something in a corner the legend is also moved along each edge until it is free
// (down or up, and right or left). Places that are over what the frame reserves or outside the map are left out.
function mapExportLegendCandidates($iLayout, $iWidth, $iHeight)
{
  $gap = MAP_EXPORT_LEGEND_GAP_MM;
  $reserved = array_map(function ($iRect) use ($gap) {
    return array($iRect[0] - $gap, $iRect[1] - $gap, $iRect[2] + $gap, $iRect[3] + $gap);
  }, mapExportDescriptionReserved($iLayout));
  $freeX = $iLayout['mapWidth'] - $iWidth;
  $freeY = $iLayout['mapHeight'] - $iHeight;
  if ($freeX < 0 || $freeY < 0)
  {
    return array();
  }
  // The reserved rectangle the legend at x, y is over, null when none
  $blocking = function ($iX, $iY) use ($reserved, $iWidth, $iHeight) {
    foreach ($reserved as $rect)
    {
      if ($iX < $rect[2] && $iX + $iWidth > $rect[0] && $iY < $rect[3] && $iY + $iHeight > $rect[1])
      {
        return $rect;
      }
    }
    return null;
  };
  $candidates = array();
  foreach (array(array(0, 0), array($freeX, 0), array(0, $freeY), array($freeX, $freeY)) as $corner)
  {
    list($cornerX, $cornerY) = $corner;
    if (is_null($blocking($cornerX, $cornerY)))
    {
      $candidates[] = array($cornerX, $cornerY);
      continue;
    }
    // Along the edge: down from a top corner, up from a bottom corner, then right from a left corner, left from a right one
    foreach (array('y', 'x') as $axis)
    {
      $x = $cornerX;
      $y = $cornerY;
      for ($moves = 0; $moves < 10 && !is_null($rect = $blocking($x, $y)); $moves++)
      {
        if ($axis == 'y')
        {
          $y = $cornerY == 0 ? $rect[3] : $rect[1] - $iHeight;
        }
        else
        {
          $x = $cornerX == 0 ? $rect[2] : $rect[0] - $iWidth;
        }
      }
      if (is_null($blocking($x, $y)) && $x >= -1e-9 && $y >= -1e-9 && $x <= $freeX + 1e-9 && $y <= $freeY + 1e-9)
      {
        $candidates[] = array(max(0, min($freeX, $x)), max(0, min($freeY, $y)));
      }
    }
  }
  return $candidates;
}

// The legend of the tracks on each page of a map with tracks, placed on the server (the web only guesses where it is
// when it places the pages): in a corner of the map, never over what the frame reserves (the copyright, the shield of
// OK Orion, the waves), and where the frame has something in the corner moved along the edge. In this order:
//   not over a track (at least MAP_EXPORT_LEGEND_TRACK_MM from it),
//   a corner without the orienteering map,
//   the corner farthest from the tracks (5 mm steps),
//   the place with the least of the map around it (5 mm around it), then the farthest from the tracks.
// Returns the pages with the place of the legend (null on a page without a track).
function mapExportPlaceTrackLegends($iParameters)
{
  $p = $iParameters;
  $layout = mapExportFrameLayout($p['paper'], $p['orientation'], $p['frame']);
  $zoom = intval(mapExportSetting('cMAP_EXPORT_ZOOM_PREVIEW', 15));
  $coursePages = $p['coursePages'];
  foreach (mapExportItemPages($layout, $p) as $index => $page)
  {
    if (!isset($coursePages[$index]))
    {
      continue;
    }
    $pageLayout = mapExportPageLayout($layout, $page);
    $mpm = $page['metersPerMm'];
    $mapRect = array(0, 0, $pageLayout['mapWidth'], $pageLayout['mapHeight']);
    // The tracks seen on the page, in mm from the upper left corner of the map
    $lines = array();
    foreach (mapExportItemTracks($p, $page) as $track)
    {
      $points = array();
      foreach ($track['points'] as $point)
      {
        $points[] = array(($point[0] - $page['left']) / $mpm, ($page['top'] - $point[1]) / $mpm);
      }
      $seen = false;
      for ($i = 0; $i < count($points) - 1 && !$seen; $i++)
      {
        $seen = mapExportSegmentHitsRect($points[$i][0], $points[$i][1], $points[$i + 1][0], $points[$i + 1][1], $mapRect);
      }
      if ($seen)
      {
        $thin = mapExportThinLine($points, array_fill(0, count($points), 0), 1);
        $lines[] = $thin[0];
      }
    }
    if (count($lines) == 0)
    {
      $coursePages[$index]['description'] = null;
      continue;
    }
    $before = $coursePages[$index]['description'];
    $rows = count($lines);
    $rowMm = mapExportFittingRowMm(is_array($before) ? floatval($before['rowMm']) : 6, $rows, $pageLayout, null);
    $width = MAP_EXPORT_DESCRIPTION_COLUMNS * $rowMm + 2 * MAP_EXPORT_DESCRIPTION_PAD_MM;
    $height = $rows * $rowMm + 2 * MAP_EXPORT_DESCRIPTION_PAD_MM;
    $best = null;
    foreach (mapExportLegendCandidates($pageLayout, $width, $height) as $candidate)
    {
      list($x, $y) = $candidate;
      $rect = array($x, $y, $x + $width, $y + $height);
      $distance = mapExportRectLinesDistance($rect, $lines);
      $onMap = mapExportMapShare($p['layerId'], $zoom, $page, $mpm, $rect) > MAP_EXPORT_LEGEND_MAP_SHARE;
      $around = mapExportMapShare($p['layerId'], $zoom, $page, $mpm, array($x - 5, $y - 5, $x + $width + 5, $y + $height + 5));
      $far = is_finite($distance) ? $distance : 10000;
      $key = array($distance < MAP_EXPORT_LEGEND_TRACK_MM ? 1 : 0, $onMap ? 1 : 0, -floor($far / 5), round($around, 2), -$far);
      if (is_null($best) || $key < $best['key'])
      {
        $best = array('key' => $key, 'x' => $x, 'y' => $y);
      }
    }
    $coursePages[$index]['description'] = is_null($best) ? $before
      : array('x' => round($best['x'], 2), 'y' => round($best['y'], 2), 'rowMm' => round($rowMm, 3));
  }
  return $coursePages;
}

// ##########################################################
// # Orders                                                   #
// ##########################################################

// An order has one or more choices (items): the map, or a course of a training package, on a paper in a scale with
// a number of copies. Each item is a PDF of its own, all paid at once. The quality is the same for all.

function mapExportText($iValue, $iMaxLength)
{
  $text = is_string($iValue) ? trim(preg_replace('/\s+/u', ' ', $iValue)) : '';
  preg_match_all('/./us', $text, $matches);
  return implode('', array_slice($matches[0], 0, $iMaxLength));
}

// What of the course must be on the map (mercator: left, bottom, right, top) and how much more around it (mm on the
// paper), for each part of the course (the parts of an OCAD course with map exchanges, else one): the PNG as it is
// drawn, the controls of IOF XML with the circles and the numbers around them, or the OCAD course as it is drawn.
// Empty when nothing is known.
function mapExportCourseContents($iCourse, $iCircleMm)
{
  if ($iCourse['sourceType'] == 'SVG' && !is_null($iCourse['svg']))
  {
    $contents = array();
    foreach ($iCourse['svg']['parts'] as $part)
    {
      $contents[] = array('extent' => array_map('floatval', $part['extent']), 'paddingMm' => 0);
    }
    return $contents;
  }
  if ($iCourse['sourceType'] == 'XML' && count($iCourse['controls']) > 0)
  {
    $xs = array();
    $ys = array();
    foreach ($iCourse['controls'] as $control)
    {
      $xs[] = mapExportMercatorX($control['lng']);
      $ys[] = mapExportMercatorY($control['lat']);
    }
    // The circle and the number outside it
    return array(array('extent' => array(min($xs), min($ys), max($xs), max($ys)), 'paddingMm' => $iCircleMm * 1.4));
  }
  if (is_null($iCourse['extent']))
  {
    return array();
  }
  $extent = $iCourse['extent'];
  return array(array('extent' => array(mapExportMercatorX($extent['xmin']), mapExportMercatorY($extent['ymin']),
                                       mapExportMercatorX($extent['xmax']), mapExportMercatorY($extent['ymax'])), 'paddingMm' => 0));
}

// The pages around the course with at least cMAP_EXPORT_COURSE_MARGIN_MM (5 mm) to the edge of the map, as few as
// possible: the grid of each part of the course (the parts of a course with map exchanges are printed one after the
// other), all in the same orientation. AUTO tries both. Null when a part needs more than cMAP_EXPORT_MAX_COLS across or
// cMAP_EXPORT_MAX_ROWS down. Returns the orientation and the parts (lng, lat, cols, rows).
function mapExportFitCourse($iCourse, $iCircleMm, $iPaper, $iOrientation, $iScale, $iFrameId = null)
{
  $contents = mapExportCourseContents($iCourse, $iCircleMm);
  if (count($contents) == 0)
  {
    return null;
  }
  $overlap = floatval(mapExportSetting('cMAP_EXPORT_OVERLAP_MM', 10));
  list($maxCols, $maxRows) = mapExportMaxGrid();
  $best = null;
  foreach ($iOrientation == 'AUTO' ? array('PORTRAIT', 'LANDSCAPE') : array($iOrientation) as $orientation)
  {
    $layout = mapExportFrameLayout($iPaper, $orientation, $iFrameId);
    $parts = array();
    $pages = 0;
    $space = INF;
    foreach ($contents as $content)
    {
      list($x0, $y0, $x1, $y1) = $content['extent'];
      $lat = mapExportLat(($y0 + $y1) / 2);
      $metersPerMm = $iScale / 1000 / cos(deg2rad($lat));
      $margin = floatval(mapExportSetting('cMAP_EXPORT_COURSE_MARGIN_MM', 5)) + $content['paddingMm'];
      $widthMm = ($x1 - $x0) / $metersPerMm + 2 * $margin;
      $heightMm = ($y1 - $y0) / $metersPerMm + 2 * $margin;
      $cols = max(1, (int) ceil(($widthMm - $overlap) / ($layout['mapWidth'] - $overlap) - 1e-9));
      $rows = max(1, (int) ceil(($heightMm - $overlap) / ($layout['mapHeight'] - $overlap) - 1e-9));
      if ($cols > $maxCols || $rows > $maxRows)
      {
        $parts = null;
        break;
      }
      $parts[] = array('lng' => mapExportLng(($x0 + $x1) / 2), 'lat' => $lat, 'cols' => $cols, 'rows' => $rows);
      $pages += $cols * $rows;
      // The space that is left, the larger the better when the pages are as many
      $space = min($space, ($layout['mapWidth'] + ($cols - 1) * ($layout['mapWidth'] - $overlap)) - $widthMm,
                   ($layout['mapHeight'] + ($rows - 1) * ($layout['mapHeight'] - $overlap)) - $heightMm);
    }
    if (!is_null($parts) && (is_null($best) || $pages < $best['pages'] || ($pages == $best['pages'] && $space > $best['space'])))
    {
      $best = array('orientation' => $orientation, 'pages' => $pages, 'space' => $space, 'parts' => $parts);
    }
  }
  return $best;
}

// The pages of an item: the grid around the center, or the grids of the parts of a course with map exchanges
// (parameters 'parts') one after the other. Each page has its index in the item, metersPerMm, the part, the place in
// the grid of the part (gridIndex, cols, rows) and the number of pages of the item (pageCount), for the frame.
function mapExportItemPages($iLayout, $iParameters)
{
  $p = $iParameters;
  // The pages of the layout of the course (the admin has placed them): each page on its own, with the control
  // description where it is placed
  if (isset($p['coursePages']) && is_array($p['coursePages']) && count($p['coursePages']) > 0)
  {
    $pages = array();
    foreach ($p['coursePages'] as $coursePage)
    {
      // A page can be turned (portrait or landscape), it has the layout of its own orientation
      $orientation = isset($coursePage['orientation']) ? $coursePage['orientation'] : $p['orientation'];
      $pageLayout = $orientation == $p['orientation'] ? $iLayout
        : mapExportFrameLayout($p['paper'], $orientation, isset($p['frame']) ? $p['frame'] : null);
      $grid = mapExportGrid($pageLayout, $p['scale'], floatval($coursePage['lng']), floatval($coursePage['lat']), 1, 1);
      $page = $grid['pages'][0];
      $page['layout'] = $pageLayout;
      $page['orientation'] = $orientation;
      $page['gridIndex'] = 0;
      $page['index'] = count($pages);
      $page['part'] = intval($coursePage['part']);
      $page['cols'] = 1;
      $page['rows'] = 1;
      $page['metersPerMm'] = $grid['metersPerMm'];
      $page['description'] = isset($coursePage['description']) ? $coursePage['description'] : null;
      $page['ads'] = isset($coursePage['ads']) && is_array($coursePage['ads']) ? $coursePage['ads'] : array();
      $page['frameCuts'] = isset($coursePage['frameCuts']) && is_array($coursePage['frameCuts']) ? $coursePage['frameCuts'] : array();
      // The tracks of a page of a map with tracks (all chosen tracks when it is missing)
      if (isset($coursePage['trackIds']) && is_array($coursePage['trackIds']))
      {
        $page['trackIds'] = array_map('strval', $coursePage['trackIds']);
      }
      $pages[] = $page;
    }
    foreach (array_keys($pages) as $index)
    {
      $pages[$index]['pageCount'] = count($pages);
    }
    // A relay course: the pages of the map of each team on each leg one after the other (relay: team, leg, code)
    if (isset($p['relayMaps']) && is_array($p['relayMaps']) && count($p['relayMaps']) > 0)
    {
      $all = array();
      foreach ($p['relayMaps'] as $map)
      {
        foreach ($pages as $page)
        {
          $page['relay'] = $map;
          $page['mapPage'] = $page['index'];
          $page['index'] = count($all);
          $all[] = $page;
        }
      }
      return $all;
    }
    return $pages;
  }
  $parts = isset($p['parts']) && is_array($p['parts']) && count($p['parts']) > 0
    ? $p['parts'] : array(array('lng' => $p['lng'], 'lat' => $p['lat'], 'cols' => $p['cols'], 'rows' => $p['rows']));
  $pages = array();
  foreach ($parts as $partIndex => $part)
  {
    $grid = mapExportGrid($iLayout, $p['scale'], floatval($part['lng']), floatval($part['lat']), intval($part['cols']), intval($part['rows']));
    foreach ($grid['pages'] as $page)
    {
      $page['gridIndex'] = $page['index'];
      $page['index'] = count($pages);
      $page['part'] = $partIndex;
      $page['cols'] = intval($part['cols']);
      $page['rows'] = intval($part['rows']);
      $page['metersPerMm'] = $grid['metersPerMm'];
      $pages[] = $page;
    }
  }
  $count = count($pages);
  foreach (array_keys($pages) as $index)
  {
    $pages[$index]['pageCount'] = $count;
  }
  return $pages;
}

// The layout of the page: its own when it is turned (a page of a course layout), else the one of the item
function mapExportPageLayout($iLayout, $iPage)
{
  return isset($iPage['layout']) ? $iPage['layout'] : $iLayout;
}

// At most this many pages across and down
function mapExportMaxGrid()
{
  return array(max(1, intval(mapExportSetting('cMAP_EXPORT_MAX_COLS', 3))), max(1, intval(mapExportSetting('cMAP_EXPORT_MAX_ROWS', 3))));
}

// How much of each page has the map (0-1), the part of the tiles of the zoom level that are on the server (or are
// under a vector tile, when the zoom level uses the vector maps)
function mapExportCoverage($iLayerId, $iZoom, $iPages)
{
  $coverage = array();
  $tiles = intval(pow(2, $iZoom));
  $vectors = mapExportUseVectors($iLayerId, $iZoom);
  foreach ($iPages as $page)
  {
    list($px0, $py0, $px1, $py1) = mapExportPixelWindow($page, $iZoom);
    $count = 0;
    $found = 0;
    for ($ty = intval(floor($py0 / 256)); $ty * 256 < $py1; $ty++)
    {
      for ($tx = intval(floor($px0 / 256)); $tx * 256 < $px1; $tx++)
      {
        $count++;
        $file = $tx >= 0 && $ty >= 0 && $tx < $tiles && $ty < $tiles ? mapExportTileFile($iLayerId, $iZoom, $tx, $ty) : '';
        if (($file != '' && is_file($file)) || ($vectors && mapExportHasVectorTile($iLayerId, $iZoom, $tx, $ty)))
        {
          $found++;
        }
      }
    }
    $coverage[] = $count == 0 ? 0 : round($found / $count, 3);
  }
  return $coverage;
}

// One item of the order checked, with what the server decides (the pages of a course, the zoom level, the price of
// each page). Has 'error' when something is wrong, so the quote can tell it for each item. $iOsm: OpenStreetMap where
// the orienteering map isn't drawn.
function mapExportCheckItem($iInput, $iQuality, $iOsm = false, $iPrint = false)
{
  global $cMAP_EXPORT_PAPERS, $cMAP_EXPORT_ORIENTATIONS, $cMAP_EXPORT_MAX_COPIES;
  $value = function ($iName, $iDefault = null) use ($iInput) {
    return is_object($iInput) && isset($iInput->$iName) ? $iInput->$iName : $iDefault;
  };
  $p = array('quality' => $iQuality);
  $p['paper'] = in_array($value('paper'), $cMAP_EXPORT_PAPERS, true) ? $value('paper') : null;
  $orientation = $value('orientation');
  if (is_null($p['paper']) || !(in_array($orientation, $cMAP_EXPORT_ORIENTATIONS, true) || $orientation === 'AUTO'))
  {
    return array('error' => 'Välj papper och liggande/stående.');
  }
  $p['copies'] = is_numeric($value('copies')) ? intval($value('copies')) : 1;
  if ($p['copies'] < 1 || $p['copies'] > $cMAP_EXPORT_MAX_COPIES)
  {
    return array('error' => 'Antalet kopior måste vara 1-' . $cMAP_EXPORT_MAX_COPIES . '.');
  }
  $p['mapTitle'] = mapExportText($value('mapTitle'), 50);
  // One of the frames of the club, the frame of the club when none is chosen
  $frame = $value('frame');
  if (!is_null($frame) && $frame !== '' && !mapExportFrameExists($frame))
  {
    return array('error' => 'Ramen finns inte.');
  }
  $p['frame'] = mapExportFrameId($frame);

  $package = null;
  $course = null;
  $p['packageId'] = is_numeric($value('packageId')) && intval($value('packageId')) > 0 ? intval($value('packageId')) : null;
  $p['courseId'] = null;
  if (!is_null($p['packageId']))
  {
    $package = mapExportLoadPackage($p['packageId']);
    if (is_null($package) || !$package['active'])
    {
      return array('error' => 'Träningspaketet finns inte.');
    }
    $course = mapExportLoadCourse(is_numeric($value('courseId')) ? intval($value('courseId')) : 0);
    if (is_null($course) || $course['packageId'] != $package['packageId'] || !$course['complete'])
    {
      return array('error' => 'Välj en bana i träningspaketet.');
    }
    $p['courseId'] = $course['courseId'];
    // A relay course: the maps of the teams on the legs the buyer has chosen, one print of each
    if (!is_null($course['svg']) && isset($course['svg']['relay']))
    {
      $maps = mapExportValidRelayMaps($value('relay'), $course['svg']['relay']);
      if (is_string($maps))
      {
        return array('error' => $maps);
      }
      $p['relayMaps'] = $maps;
      $p['copies'] = count($maps);
    }
    // The course is drawn on the map of the package
    $p['layerId'] = mapExportLayerId($package['layerId']);
    $prices = $package['prices'];
  }
  else
  {
    $layers = mapExportLayers();
    $p['layerId'] = is_string($value('layerId')) && isset($layers[$value('layerId')]) ? $value('layerId') : mapExportLayerId(null);
    $prices = mapExportMapPrices();
  }
  // The map with running or ski tracks: the price of the map, the pages placed by the web around the tracks
  $tracks = null;
  if (is_null($package) && !is_null($value('trackIds')))
  {
    $tracks = mapExportValidTracks(json_decode(json_encode($value('trackIds')), true));
    if (is_string($tracks))
    {
      return array('error' => $tracks);
    }
    $p['trackIds'] = array_column($tracks, 'trackId');
  }
  // Printed by the club: the price per runner (the copies) of the package or of the map without a course
  $print = null;
  if ($iPrint)
  {
    $print = is_null($package) ? mapExportGeneralPrint() : $package['print'];
    if (!mapExportPrintOffered($print))
    {
      return array('error' => (is_null($package) ? 'Kartan' : 'Träningspaketet') . ' skrivs inte ut av klubben.');
    }
    $p['delivery'] = 'PRINT';
  }
  // One of the scales, or the scale of the training package. A course with layouts (OCAD, the admin has placed the
  // pages) only in the scales of its layouts.
  $courseLayouts = is_null($course) ? array() : $course['layouts'];
  $scales = mapExportSetting('cMAP_EXPORT_SCALES', array(10000));
  if (!is_null($package) && !in_array($package['scale'], $scales, true))
  {
    $scales[] = $package['scale'];
  }
  if (count($courseLayouts) > 0)
  {
    $scales = array_values(array_unique(array_map(function ($iLayout) {
      return intval($iLayout['scale']);
    }, $courseLayouts)));
  }
  $p['scale'] = is_numeric($value('scale')) ? intval($value('scale')) : (is_null($package) ? 0 : $package['scale']);
  if (!in_array($p['scale'], $scales, true))
  {
    return array('error' => 'Välj en av skalorna 1:' . implode(', 1:', array_map('mapExportThousands', $scales)) . '.');
  }

  list($maxCols, $maxRows) = mapExportMaxGrid();
  $courseLayout = null;
  foreach ($courseLayouts as $layout)
  {
    if (intval($layout['scale']) == $p['scale'] && $layout['paper'] == $p['paper'])
    {
      $courseLayout = $layout;
    }
  }
  if (count($courseLayouts) > 0 && is_null($courseLayout))
  {
    return array('error' => 'Banan säljs inte på ' . $p['paper'] . ' i 1:' . mapExportThousands($p['scale']) . '.');
  }
  if (!is_null($courseLayout))
  {
    // The pages of the course as the admin has placed them, with the control descriptions
    $p['orientation'] = $courseLayout['orientation'];
    $p['coursePages'] = array();
    foreach ($courseLayout['pages'] as $coursePage)
    {
      $p['coursePages'][] = array('part' => intval($coursePage['part']),
                                  'orientation' => isset($coursePage['orientation']) ? $coursePage['orientation'] : $courseLayout['orientation'],
                                  'lng' => mapExportLng(floatval($coursePage['x'])),
                                  'lat' => mapExportLat(floatval($coursePage['y'])), 'description' => $coursePage['description'],
                                  'ads' => isset($coursePage['ads']) ? $coursePage['ads'] : array(),
                                  'frameCuts' => isset($coursePage['frameCuts']) ? $coursePage['frameCuts'] : array());
    }
    $p['cols'] = 1;
    $p['rows'] = 1;
    $p['lng'] = $p['coursePages'][0]['lng'];
    $p['lat'] = $p['coursePages'][0]['lat'];
  }
  elseif (!is_null($tracks))
  {
    $trackPages = mapExportValidTrackPages(json_decode(json_encode($value('trackPages')), true), $p['trackIds']);
    if (is_string($trackPages))
    {
      return array('error' => $trackPages);
    }
    $p['coursePages'] = $trackPages;
    // The orientation chosen, else the one of most pages (each page has its own)
    $landscapes = count(array_filter($trackPages, function ($iPage) {
      return $iPage['orientation'] == 'LANDSCAPE';
    }));
    $p['orientation'] = $orientation !== 'AUTO' ? $orientation : ($landscapes * 2 > count($trackPages) ? 'LANDSCAPE' : 'PORTRAIT');
    $p['cols'] = 1;
    $p['rows'] = 1;
    $p['lng'] = $trackPages[0]['lng'];
    $p['lat'] = $trackPages[0]['lat'];
    // The legend of each page where the server finds the best corner (the map, the frame and the tracks)
    $p['coursePages'] = mapExportPlaceTrackLegends($p);
  }
  elseif (!is_null($course))
  {
    // The pages around the course, decided here
    $fit = mapExportFitCourse($course, $package['circleMm'], $p['paper'], $orientation, $p['scale'], $p['frame']);
    if (is_null($fit))
    {
      return array('error' => 'Banan får inte plats på ' . $maxCols . ' × ' . $maxRows . ' sidor ' . $p['paper'] . ' i 1:' . mapExportThousands($p['scale']) . '.');
    }
    $p['orientation'] = $fit['orientation'];
    // The first part, and all parts when the course has map exchanges
    $p['cols'] = $fit['parts'][0]['cols'];
    $p['rows'] = $fit['parts'][0]['rows'];
    $p['lng'] = $fit['parts'][0]['lng'];
    $p['lat'] = $fit['parts'][0]['lat'];
    if (count($fit['parts']) > 1)
    {
      $p['parts'] = $fit['parts'];
    }
  }
  else
  {
    if ($orientation === 'AUTO')
    {
      return array('error' => 'Välj liggande eller stående.');
    }
    $p['orientation'] = $orientation;
    $p['cols'] = is_numeric($value('cols')) ? intval($value('cols')) : 1;
    $p['rows'] = is_numeric($value('rows')) ? intval($value('rows')) : 1;
    if ($p['cols'] < 1 || $p['rows'] < 1 || $p['cols'] > $maxCols || $p['rows'] > $maxRows)
    {
      return array('error' => 'Högst ' . $maxCols . ' sidor på bredden och ' . $maxRows . ' på höjden.');
    }
    $p['lng'] = is_numeric($value('lng')) ? floatval($value('lng')) : null;
    $p['lat'] = is_numeric($value('lat')) ? floatval($value('lat')) : null;
    if (is_null($p['lng']) || is_null($p['lat']) || abs($p['lat']) > 80 || abs($p['lng']) > 180)
    {
      return array('error' => 'Välj var kartan ska vara.');
    }
    $extent = mapExportSetting('cMAP_EXPORT_EXTENT', null);
    if (is_array($extent) && count($extent) == 4 &&
        ($p['lng'] < $extent[0] || $p['lat'] < $extent[1] || $p['lng'] > $extent[2] || $p['lat'] > $extent[3]))
    {
      return array('error' => 'Mitten av sidorna är utanför kartan.');
    }
  }
  if (is_null(mapExportPrice($prices, $iQuality, $p['paper'], 1, 1)))
  {
    return array('error' => mapExportQualityName($iQuality) . ' på ' . $p['paper'] . ' säljs inte.');
  }
  $p['zoom'] = mapExportZoom($iQuality, $p['scale'], $p['lat']);
  // OpenStreetMap where the orienteering map isn't drawn
  $p['osm'] = $iOsm && mapExportOsmEnabled();
  $layout = mapExportFrameLayout($p['paper'], $p['orientation'], $p['frame']);
  $itemPages = mapExportItemPages($layout, $p);
  $pages = count($itemPages);

  // The years the maps of each page are drawn (saved, the copyright of the page), and the price of each page: a page
  // where less than MAP_EXPORT_NEW_MIN_PERCENT of the whole page is drawn after the break year has the price of the
  // older maps (not a training package, it has its own prices)
  $shapes = mapExportAreaShapes($p['layerId']);
  $old = is_null($package) ? mapExportOldPrices() : null;
  $p['pageYears'] = array();
  $p['pageOld'] = array();
  $p['pageNewer'] = array();
  $p['pageAmounts'] = array();
  $amount = 0;
  foreach ($itemPages as $page)
  {
    $years = mapExportRectYearRange($shapes, $page['left'], $page['top'], $page['right'], $page['bottom']);
    $isOld = false;
    $newer = null;
    if (!is_null($old) && !is_null($years))
    {
      // Of the whole page (also where no map is drawn)
      $newer = mapExportRectNewerPercent($shapes, $page['left'], $page['top'], $page['right'], $page['bottom'],
                                         $old['breakYear'], 48, true);
      $isOld = $newer < MAP_EXPORT_NEW_MIN_PERCENT;
    }
    $price = $isOld ? $old['prices'][$iQuality][$p['paper']] : $prices[$iQuality][$p['paper']];
    $pageAmount = round($price['base'] + max(0, $p['copies'] - 1) * $price['copy'], 2);
    // A course costs per course, however many pages it gets (map exchanges, or more pages to fit it): the first
    // page has the price
    if (!is_null($course) && count($p['pageAmounts']) > 0)
    {
      $pageAmount = 0;
    }
    // Printed: the price per runner for all the pages (on the first page)
    if (!is_null($print))
    {
      $isOld = false;
      $pageAmount = count($p['pageAmounts']) == 0 ? round($print['price'] * $p['copies'], 2) : 0;
    }
    $p['pageYears'][] = $years;
    $p['pageOld'][] = $isOld;
    // How much of the whole page (%) is drawn after the break year, null = no break year or no area
    $p['pageNewer'][] = $newer;
    $p['pageAmounts'][] = $pageAmount;
    $amount = round($amount + $pageAmount, 2);
  }
  $p['amount'] = $amount;
  $p['pages'] = $pages;

  // Every page must have something of the map in the quality (the best zoom level is often not everywhere)
  $coverage = mapExportCoverage($p['layerId'], $p['zoom'], $itemPages);
  $item = array('parameters' => $p, 'package' => $package, 'course' => $course, 'amount' => $amount, 'pages' => $pages,
                'copies' => $p['copies'], 'coverage' => $coverage, 'print' => $print, 'tracks' => $tracks);
  $item['parameters']['title'] = mapExportItemTitle($item);
  $empty = array_keys(array_filter($coverage, function ($iCoverage) {
    return $iCoverage <= 0;
  }));
  if (count($empty) > 0)
  {
    $quality = mapExportStrToLower(mapExportQualityName($iQuality));
    $item['error'] = count($empty) == $pages
      ? 'Kartan finns inte här i ' . $quality . '.'
      : (count($empty) == 1 ? 'Sida ' : 'Sidorna ') . implode(', ', array_map(function ($iIndex) {
          return $iIndex + 1;
        }, $empty)) . ' har ingen karta i ' . $quality . '.';
  }
  return $item;
}

// The items checked, each with an error or the price (the order isn't saved)
function mapExportQuote($iInput)
{
  global $cMAP_EXPORT_QUALITIES;
  $quality = is_object($iInput) && isset($iInput->quality) && in_array($iInput->quality, $cMAP_EXPORT_QUALITIES, true) ? $iInput->quality : null;
  if (is_null($quality))
  {
    trigger_error('Välj kvalitet.', E_USER_ERROR);
  }
  if (!is_object($iInput) || !isset($iInput->items) || !is_array($iInput->items) || count($iInput->items) == 0 || count($iInput->items) > 20)
  {
    trigger_error('Välj 1-20 kartor.', E_USER_ERROR);
  }
  $osm = isset($iInput->osm) && $iInput->osm === true;
  // Printed by the club (all items), or a PDF of the buyer
  $delivery = isset($iInput->delivery) && $iInput->delivery === 'PRINT' ? 'PRINT' : 'PDF';
  $order = array('quality' => $quality, 'osm' => $osm, 'items' => array(), 'amount' => 0, 'pages' => 0, 'copies' => 0,
                 'delivery' => $delivery, 'printDays' => 0, 'printEmail' => '');
  foreach ($iInput->items as $input)
  {
    $item = mapExportCheckItem($input, $quality, $osm, $delivery == 'PRINT');
    $order['items'][] = $item;
    if (!isset($item['error']))
    {
      $order['amount'] = round($order['amount'] + $item['amount'], 2);
      $order['pages'] += $item['pages'];
      $order['copies'] += $item['copies'];
      // The longest time before the training, the responsible of the first item
      if (!is_null($item['print']))
      {
        $order['printDays'] = max($order['printDays'], $item['print']['days']);
        $order['printEmail'] = $order['printEmail'] != '' ? $order['printEmail'] : $item['print']['email'];
      }
    }
  }
  return $order;
}

// The order checked, every item, an error when something is wrong
function mapExportValidOrder($iInput)
{
  $order = mapExportQuote($iInput);
  foreach ($order['items'] as $index => $item)
  {
    if (isset($item['error']))
    {
      trigger_error((count($order['items']) > 1 ? 'Val ' . ($index + 1) . ': ' : '') . $item['error'], E_USER_ERROR);
    }
  }
  return $order;
}

function mapExportStrToLower($iText)
{
  return function_exists('mb_strtolower') ? mb_strtolower($iText, 'UTF-8') : strtolower($iText);
}

// What an item is, e.g. "Höstträning – Bana 3, 2 sidor A4 stående, 1:10 000, hög kvalitet, 3 kopior"
function mapExportItemTitle($iItem)
{
  $p = $iItem['parameters'];
  $what = is_null($iItem['package']) ? 'Karta' : $iItem['package']['title'] . ' – ' . $iItem['course']['name'];
  // The map with tracks: the names of the tracks (shortened when there are many)
  if (isset($iItem['tracks']) && is_array($iItem['tracks']) && count($iItem['tracks']) > 0)
  {
    $all = implode(', ', array_column($iItem['tracks'], 'name'));
    $names = mapExportText($all, 100);
    $what = 'Spårkarta (' . $names . ($names != mapExportText($all, 10000) ? '…' : '') . ')';
  }
  // A relay course: the teams and the legs, a map (one print) of each team on each leg
  $relay = isset($p['relayMaps']) && is_array($p['relayMaps']) && count($p['relayMaps']) > 0;
  if ($relay)
  {
    $what .= ' (' . mapExportRelayText($p['relayMaps']) . ')';
  }
  $copies = intval($iItem['copies']);
  return $what . ', ' . $iItem['pages'] . ($iItem['pages'] == 1 ? ' sida ' : ' sidor ') . $p['paper'] .
         ($p['orientation'] == 'LANDSCAPE' ? ' liggande' : ' stående') . ', 1:' . mapExportThousands($p['scale']) . ', ' .
         mapExportStrToLower(mapExportQualityName($p['quality'])) . (empty($p['osm']) ? '' : ', med OpenStreetMap') . ', ' .
         (isset($p['delivery']) && $p['delivery'] == 'PRINT' ? 'utskriven, ' . ($copies == 1 ? '1 utskrift' : $copies . ' utskrifter')
                                                            : ($relay ? $copies . ($copies == 1 ? ' karta' : ' kartor') : mapExportCopies($copies)));
}

// What the order is, all items
function mapExportOrderTitle($iOrder)
{
  if (count($iOrder['items']) == 1)
  {
    return mapExportText($iOrder['items'][0]['parameters']['title'], 255);
  }
  $names = array();
  foreach ($iOrder['items'] as $item)
  {
    $p = $item['parameters'];
    $names[] = (is_null($item['course']) ? (empty($item['tracks']) ? 'Karta' : 'Spårkarta') : $item['course']['name']) . ' ' .
               $p['paper'] . ' 1:' . mapExportThousands($p['scale']);
  }
  return mapExportText(count($iOrder['items']) . ' kartor: ' . implode(', ', $names), 255);
}

// The saved parameters of the order
function mapExportOrderParameters($iOrder)
{
  return array('quality' => $iOrder['quality'], 'items' => array_map(function ($iItem) {
    return $iItem['parameters'];
  }, $iOrder['items']));
}

// One item of the order as the frame and the page use it: its parameters, copies and amount with the payment of the
// order. $iOrder is from the database, or a quote (orderId 0, for the preview).
function mapExportItemOrder($iOrder, $iItemIndex)
{
  $items = $iOrder['parameters']['items'];
  if (!isset($items[$iItemIndex]))
  {
    trigger_error('Kartan finns inte i köpet.', E_USER_ERROR);
  }
  $p = $items[$iItemIndex];
  return array(
    'orderId' => $iOrder['orderId'],
    'token' => isset($iOrder['token']) ? $iOrder['token'] : '',
    'itemIndex' => $iItemIndex,
    'title' => $p['title'],
    'parameters' => $p,
    'copies' => $p['copies'],
    'amount' => $p['amount'],
    'pages' => $p['pages'],
    'status' => $iOrder['status'],
    'paymentMethod' => isset($iOrder['paymentMethod']) ? $iOrder['paymentMethod'] : 'SWISH',
    'orderCode' => mapExportOrderCode($iOrder['orderId']),
    'paidAmount' => $iOrder['status'] == 'PAID' ? $p['amount'] : 0,
    'paidDate' => isset($iOrder['paidDate']) ? $iOrder['paidDate'] : null,
    'payerAlias' => isset($iOrder['payerAlias']) ? $iOrder['payerAlias'] : null,
    'creDate' => $iOrder['creDate']
  );
}

// A text over the whole map of the preview (e.g. EJ BETALD), at 45 degrees, about ten on a page: half transparent red
// with a white edge under it, so it is seen on a light and a dark map. In rows, every other row moved half a step.
function mapExportWatermarkSvg($iLayout, $iText, $iCount = 10)
{
  $n = 'mapExportSvgNumber';
  $x0 = $iLayout['mapX'];
  $y0 = $iLayout['mapY'];
  $width = $iLayout['mapWidth'];
  $height = $iLayout['mapHeight'];
  // The room of one text, and the text a little longer than the room is wide (it is at 45 degrees)
  $step = sqrt($width * $height / max(1, $iCount));
  $stepX = 1.15 * $step;
  $stepY = 0.87 * $step;
  $size = 0.85 * $step / max(0.1, mapExportTextWidth($iText, 1, true));
  $svg = sprintf('<g clip-path="url(#mapClip)" font-family="Helvetica, Arial, sans-serif" font-weight="bold" font-size="%s" ' .
                 'text-anchor="middle" fill="#c4001a" fill-opacity="0.6" stroke="#ffffff" stroke-opacity="0.8" stroke-width="%s" ' .
                 'stroke-linejoin="round" paint-order="stroke">',
                 $n($size), $n($size * 0.08));
  $rows = (int) ceil($height / $stepY) + 1;
  $cols = (int) ceil($width / $stepX) + 1;
  for ($row = 0; $row < $rows; $row++)
  {
    // From the middle of the map
    $cy = $y0 + $height / 2 + ($row - ($rows - 1) / 2) * $stepY;
    for ($col = -1; $col <= $cols; $col++)
    {
      $cx = $x0 + $width / 2 + ($col - ($cols - 1) / 2 + ($row % 2) * 0.5) * $stepX;
      // The middle of the capital letters at the point
      $svg .= sprintf('<text x="%s" y="%s" transform="rotate(-45 %s %s)">%s</text>', $n($cx), $n($cy + 0.36 * $size), $n($cx), $n($cy),
                      mapExportXml($iText));
    }
  }
  return $svg . '</g>';
}

// The preview of all pages of all items as SVG: array('items', 'warnings' (e.g. OpenStreetMap that couldn't be had))
function mapExportPreview($iOrder)
{
  $order = array('orderId' => 0, 'parameters' => mapExportOrderParameters($iOrder), 'status' => $iOrder['amount'] > 0 ? 'UNPAID' : 'FREE',
                 'creDate' => date('Y-m-d H:i:s'));
  $result = array();
  $warnings = array();
  $previewZoom = intval(mapExportSetting('cMAP_EXPORT_ZOOM_PREVIEW', 15));
  foreach ($iOrder['items'] as $index => $item)
  {
    $itemOrder = mapExportItemOrder($order, $index);
    $p = $item['parameters'];
    $layout = mapExportFrameLayout($p['paper'], $p['orientation'], $p['frame']);
    $courseImages = mapExportCourseOverview($item['course']);
    $pages = array();
    $pageLandscape = array();
    // The maps of a relay have the same pages, the map image of each page once
    $images = array();
    foreach (mapExportItemPages($layout, $p) as $page)
    {
      $pageLayout = mapExportPageLayout($layout, $page);
      // OpenStreetMap as in the PDF, at most the zoom level of the preview
      $osm = empty($p['osm']) ? null : mapExportOsmState($p['scale'], $p['lat'], min($p['zoom'], $previewZoom));
      // The map is also seen through the holes in the frame
      list($areaLayout, $areaPage) = mapExportMapArea($pageLayout, $page, $page['metersPerMm']);
      $imageKey = (isset($page['mapPage']) ? $page['mapPage'] : -1 - $page['index']) . ':' .
                  md5(json_encode(isset($areaLayout['mapArea']) ? $areaLayout['mapArea'] : null));
      if (!isset($images[$imageKey]))
      {
        $images[$imageKey] = mapExportPreviewImage($areaLayout, $areaPage, $page['metersPerMm'], $p['layerId'], $courseImages, 900, $osm);
      }
      $image = $images[$imageKey];
      // EJ BETALD over the map until it is paid (not on a free map)
      $pages[] = mapExportPageSvg($pageLayout, $page, $page['metersPerMm'], $itemOrder, $item['package'], $item['course'], $image,
                                  $iOrder['amount'] > 0 ? 'EJ BETALD' : '', $image['osm']);
      $pageLandscape[] = $pageLayout['pageWidth'] > $pageLayout['pageHeight'];
      $warning = mapExportOsmWarning($osm);
      if (!is_null($warning) && !in_array($warning, $warnings, true))
      {
        $warnings[] = $warning;
      }
    }
    $result[] = array('title' => $p['title'], 'landscape' => $p['orientation'] == 'LANDSCAPE', 'pages' => $pages,
                      'pageLandscape' => $pageLandscape);
  }
  return array('items' => $result, 'warnings' => $warnings);
}

// The example of the layer (cMAP_EXPORT_EXAMPLES: lng, lat, meters) and its zoom levels, null when it has none
function mapExportExample($iLayerId)
{
  $examples = mapExportSetting('cMAP_EXPORT_EXAMPLES', array());
  $layers = mapExportLayers();
  if (!is_array($examples) || !isset($examples[$iLayerId]) || !isset($layers[$iLayerId]))
  {
    return null;
  }
  $example = $examples[$iLayerId];
  if (!is_array($example) || !isset($example['lng'], $example['lat'], $example['meters']) || floatval($example['meters']) <= 0)
  {
    return null;
  }
  $levels = mapExportZoomLevels();
  $maxZoom = max($levels);
  $minZoom = min(intval(mapExportSetting('cMAP_EXPORT_ZOOM_PREVIEW', 14)), min($levels));
  return array('lng' => floatval($example['lng']), 'lat' => floatval($example['lat']),
               'meters' => min(1000, floatval($example['meters'])), 'minZoom' => $minZoom, 'maxZoom' => $maxZoom);
}

// The example of the layer in the zoom level as a PNG file (the tiles exactly at their pixels, not scaled), made once
// and saved in the cache. Null when there is no example or the zoom level is outside it.
function mapExportExampleFile($iLayerId, $iZoom)
{
  $example = mapExportExample($iLayerId);
  if (is_null($example) || $iZoom < $example['minZoom'] || $iZoom > $example['maxZoom'])
  {
    return null;
  }
  $file = mapExportCacheDir() . '/example_' . md5(json_encode(array($iLayerId, mapExportTileFile($iLayerId, $iZoom, 0, 0), $example))) .
          '_' . $iZoom . '.png';
  if (is_file($file))
  {
    return $file;
  }
  $x = mapExportMercatorX($example['lng']);
  $y = mapExportMercatorY($example['lat']);
  // Metres on the ground are more in Mercator
  $half = $example['meters'] / 2 / cos(deg2rad($example['lat']));
  list($px0, $py0, $px1, $py1) = mapExportPixelWindow(array('left' => $x - $half, 'top' => $y + $half, 'right' => $x + $half,
                                                            'bottom' => $y - $half), $iZoom);
  $image = mapExportRasterWindow($iLayerId, $iZoom, $px0, $py0, $px1, $py1, null);
  imagesavealpha($image, false);
  imagepng($image, $file . '.tmp', 9);
  mapExportImageDestroy($image);
  @rename($file . '.tmp', $file);
  return $file;
}

// An A4 page of the frame over the map, as a preview (SVG with the map as JPEG), so the buyer can see the frames side by
// side: at the example of the layer (cMAP_EXPORT_EXAMPLES), else in the middle of cMAP_EXPORT_EXTENT, in the default
// scale. Made once and saved in the cache. Null when the frame doesn't exist.
function mapExportFrameExampleFile($iFrameId, $iLayerId)
{
  if (!mapExportFrameExists($iFrameId))
  {
    return null;
  }
  $layerId = mapExportLayerId($iLayerId);
  $example = mapExportExample($layerId);
  $extent = mapExportSetting('cMAP_EXPORT_EXTENT', null);
  if (!is_null($example))
  {
    list($lng, $lat) = array($example['lng'], $example['lat']);
  }
  elseif (is_array($extent) && count($extent) == 4)
  {
    list($lng, $lat) = array(($extent[0] + $extent[2]) / 2, ($extent[1] + $extent[3]) / 2);
  }
  else
  {
    return null;
  }
  $scale = intval(mapExportSetting('cMAP_EXPORT_DEFAULT_SCALE', 10000));
  $frameFile = __DIR__ . '/mapExportFrames/' . $iFrameId . '.php';
  $file = mapExportCacheDir() . '/frame_' . $iFrameId . '_' .
          md5(json_encode(array($layerId, mapExportTileFile($layerId, 0, 0, 0), $lng, $lat, $scale, filemtime($frameFile),
                                filemtime(__FILE__)))) . '.svg';
  if (is_file($file))
  {
    return $file;
  }
  $layout = mapExportFrameLayout('A4', 'PORTRAIT', $iFrameId);
  $grid = mapExportGrid($layout, $scale, $lng, $lat, 1, 1);
  $page = $grid['pages'][0];
  $image = mapExportPreviewImage($layout, $page, $grid['metersPerMm'], $layerId, null, 600);
  $order = array('orderId' => 0, 'token' => '', 'itemIndex' => 0, 'title' => '', 'copies' => 1, 'amount' => 0, 'pages' => 1, 'status' => 'FREE',
                 'paidAmount' => 0, 'paidDate' => null, 'payerAlias' => null, 'creDate' => date('Y-m-d H:i:s'),
                 'parameters' => array('mapTitle' => '', 'scale' => $scale, 'cols' => 1, 'rows' => 1, 'quality' => 'BASE', 'paper' => 'A4',
                                       'copies' => 1, 'frame' => $iFrameId));
  file_put_contents($file . '.tmp', mapExportPageSvg($layout, $page, $grid['metersPerMm'], $order, null, null, $image));
  @rename($file . '.tmp', $file);
  return $file;
}

// The version of the examples (EXAMPLE, FRAME_EXAMPLE): another when a frame, the drawing of the map or the place of
// the example is changed. The browser keeps an example for a day, with the version in its address it gets the new one.
function mapExportExampleVersion($iFrameIds)
{
  $files = array(__FILE__, __DIR__ . '/mapExportFrame.php', __DIR__ . '/mapExportPdf.php');
  foreach ($iFrameIds as $frameId)
  {
    if (mapExportFrameExists($frameId))
    {
      $files[] = __DIR__ . '/mapExportFrames/' . $frameId . '.php';
    }
  }
  $times = array();
  foreach ($files as $file)
  {
    $times[] = is_file($file) ? filemtime($file) : 0;
  }
  return substr(md5(json_encode(array($times, mapExportSetting('cMAP_EXPORT_EXAMPLES', null), mapExportSetting('cMAP_EXPORT_EXTENT', null),
                                      mapExportSetting('cMAP_EXPORT_DEFAULT_SCALE', null), mapExportSetting('cMAP_EXPORT_TITLE', null),
                                      mapExportLayers()))), 0, 10);
}

function mapExportCacheDir()
{
  $dir = rtrim(mapExportSetting('cMAP_EXPORT_CACHE_DIR', ''), '/\\');
  if ($dir == '')
  {
    $dir = rtrim(sys_get_temp_dir(), '/\\') . '/mapExport';
  }
  if (!is_dir($dir) && !@mkdir($dir, 0700, true))
  {
    trigger_error('Kunde inte skapa katalogen för kartorna (cMAP_EXPORT_CACHE_DIR).', E_USER_ERROR);
  }
  return $dir;
}

function mapExportOrderDir($iOrder)
{
  $dir = mapExportCacheDir() . '/order' . intval($iOrder['orderId']) . '_' . $iOrder['token'];
  if (!is_dir($dir) && !@mkdir($dir, 0700, true))
  {
    trigger_error('Kunde inte skapa katalogen för kartan.', E_USER_ERROR);
  }
  return $dir;
}

// Removes the PDF files that are older than cMAP_EXPORT_CACHE_DAYS, at most once an hour (they are made again from
// the order when needed)
function mapExportCleanCache()
{
  $root = mapExportCacheDir();
  $marker = $root . '/.cleaned';
  if (is_file($marker) && filemtime($marker) > time() - 3600)
  {
    return;
  }
  @touch($marker);
  $limit = time() - 86400 * max(1, intval(mapExportSetting('cMAP_EXPORT_CACHE_DAYS', 14)));
  foreach (glob($root . '/order*', GLOB_ONLYDIR) as $dir)
  {
    if (filemtime($dir) < $limit)
    {
      foreach (glob($dir . '/*') as $file)
      {
        @unlink($file);
      }
      @rmdir($dir);
    }
  }
}

// The PDF of an item (the item order from mapExportItemOrder)
function mapExportPdfFile($iItemOrder)
{
  return mapExportOrderDir($iItemOrder) . '/item' . intval($iItemOrder['itemIndex']) . '.pdf';
}

// The item with its package and course, for the rendering
function mapExportOrderContext($iItemOrder)
{
  $p = $iItemOrder['parameters'];
  $package = is_null($p['packageId']) ? null : mapExportLoadPackage($p['packageId']);
  $course = is_null($p['courseId']) ? null : mapExportLoadCourse($p['courseId']);
  if (!is_null($p['packageId']) && (is_null($package) || is_null($course)))
  {
    trigger_error('Träningspaketet eller banan finns inte längre.', E_USER_ERROR);
  }
  $layout = mapExportFrameLayout($p['paper'], $p['orientation'], isset($p['frame']) ? $p['frame'] : null);
  return array('package' => $package, 'course' => $course, 'layout' => $layout, 'pages' => mapExportItemPages($layout, $p));
}

// Makes one page of the PDF of an item and saves it (the page and its images) in the folder of the order, so a large
// map can be made one page per request. Nothing is done when the page is already made. The page is georeferenced
// (the map rectangle, see MapExportPdfPage::setGeoreference). The PDF has no layers (optional content): some readers
// drew them in another order than the page draws them.
function mapExportRenderPage($iItemOrder, $iPageIndex, $iContext = null)
{
  $dir = mapExportOrderDir($iItemOrder);
  $file = $dir . '/item' . intval($iItemOrder['itemIndex']) . '_page' . intval($iPageIndex) . '.ser';
  if (is_file($file) || is_file(mapExportPdfFile($iItemOrder)))
  {
    return;
  }
  $context = is_null($iContext) ? mapExportOrderContext($iItemOrder) : $iContext;
  if (!isset($context['pages'][$iPageIndex]))
  {
    trigger_error('Sidan finns inte.', E_USER_ERROR);
  }
  $p = $iItemOrder['parameters'];
  $page = $context['pages'][$iPageIndex];
  $layout = mapExportPageLayout($context['layout'], $page);
  $pdfPage = new MapExportPdfPage($layout['pageWidth'], $layout['pageHeight'], $dir);
  $pdfPage->setGeoreference($layout['mapX'], $layout['mapY'], $layout['mapWidth'], $layout['mapHeight'], mapExportLng($page['left']),
                            mapExportLat($page['bottom']), mapExportLng($page['right']), mapExportLat($page['top']));
  // OpenStreetMap where the orienteering map isn't drawn (when the server still has it)
  $osm = !empty($p['osm']) && mapExportOsmEnabled() ? mapExportOsmState($p['scale'], $p['lat'], $p['zoom']) : null;
  // The white areas of the course clip the map away (nothing of the map is under them)
  $white = mapExportCourseWhitePolygons($layout, $page, $page['metersPerMm'], $context['course']);
  // What of the vector maps all pages of the item show (also through the holes in the frame), so the tiles they share
  // are the same (in the PDF once)
  $areaPages = array();
  foreach ($context['pages'] as $other)
  {
    list(, $areaPages[]) = mapExportMapArea(mapExportPageLayout($context['layout'], $other), $other, $other['metersPerMm']);
  }
  $cull = mapExportVectorCull($areaPages, mapExportCourseWhiteMercator($layout, $context['course']));
  // The map is also seen through the holes in the frame
  list($areaLayout, $areaPage) = mapExportMapArea($layout, $page, $page['metersPerMm']);
  $mapOver = mapExportDrawMap($pdfPage, $areaLayout, $areaPage, $page['metersPerMm'], mapExportLayerId(isset($p['layerId']) ? $p['layerId'] : null),
                              $p['zoom'], mapExportCourseChunks($context['course']), $osm, mapExportIsSprint($p['scale']), $white, $cull);
  $svg = new MapExportSvg($pdfPage);
  if ($mapOver != '')
  {
    // The colours of the map over the lower purple
    $svg->setInsert('mapOver', $mapOver);
  }
  unset($mapOver);
  $svg->draw(mapExportPageSvg($layout, $page, $page['metersPerMm'], $iItemOrder, $context['package'], $context['course'], null, '',
                              !is_null($osm) && $osm->used));
  if (file_put_contents($file . '.tmp', serialize($pdfPage)) === false || !rename($file . '.tmp', $file))
  {
    trigger_error('Kunde inte spara sidan.', E_USER_ERROR);
  }
}

// The PDF of an item (made when it is missing), returns the file
function mapExportBuildPdf($iItemOrder)
{
  $pdf = mapExportPdfFile($iItemOrder);
  if (is_file($pdf))
  {
    @touch(dirname($pdf));
    return $pdf;
  }
  $dir = dirname($pdf);
  $item = intval($iItemOrder['itemIndex']);
  $lock = fopen($dir . '/lock' . $item, 'c');
  flock($lock, LOCK_EX);
  if (!is_file($pdf))
  {
    $context = mapExportOrderContext($iItemOrder);
    $pages = array();
    foreach ($context['pages'] as $page)
    {
      mapExportRenderPage($iItemOrder, $page['index'], $context);
      $page = unserialize(file_get_contents($dir . '/item' . $item . '_page' . $page['index'] . '.ser'));
      if (!($page instanceof MapExportPdfPage))
      {
        trigger_error('En sida av kartan kunde inte läsas.', E_USER_ERROR);
      }
      $pages[] = $page;
    }
    mapExportReportProgress('pdf', 0, 1);
    mapExportWritePdf($pdf . '.tmp', $pages, mapExportOrderCode($iItemOrder['orderId']) . ' ' . $iItemOrder['title']);
    rename($pdf . '.tmp', $pdf);
    foreach (glob($dir . '/item' . $item . '_page*.ser') as $file)
    {
      @unlink($file);
    }
  }
  flock($lock, LOCK_UN);
  fclose($lock);
  return $pdf;
}

// ##########################################################
// # When the maps are drawn: the areas of the administrator  #
// ##########################################################

// An area of a map (layer) with the year it is drawn (MAP_AREAS, the polygon as JSON [[lng, lat], ...]). The areas
// may overlap, the newest year counts where they do.

// Is there the table MAP_AREAS (a database where the last part of sportclub_patch_2.8.sql isn't run has not)
function mapExportHasAreasTable()
{
  static $has = null;
  if (is_null($has))
  {
    $result = \db\mysql_query("SHOW TABLES LIKE 'MAP_AREAS'");
    $has = $result !== false && \db\mysql_num_rows($result) > 0;
  }
  return $has;
}

// The areas, of one layer or of all, the newest first
function mapExportLoadAreas($iLayerId = null)
{
  $areas = array();
  if (!mapExportHasAreasTable())
  {
    return $areas;
  }
  $result = sqlQueryOrError("SELECT AREA_ID, LAYER_ID, NAME, MAP_YEAR, POLYGON FROM MAP_AREAS" .
                            (is_null($iLayerId) ? "" : " WHERE LAYER_ID = '" . \db\mysql_real_escape_string($iLayerId) . "'") .
                            " ORDER BY MAP_YEAR DESC, AREA_ID DESC");
  while ($row = \db\mysql_fetch_assoc($result))
  {
    $polygon = json_decode($row['POLYGON'], true);
    $areas[] = array(
      'areaId' => intval($row['AREA_ID']),
      'layerId' => $row['LAYER_ID'],
      'name' => is_null($row['NAME']) ? '' : $row['NAME'],
      'year' => intval($row['MAP_YEAR']),
      'polygon' => is_array($polygon) ? $polygon : array()
    );
  }
  \db\mysql_free_result($result);
  return $areas;
}

// The areas of the layer in mercator for the calculations, the newest first: array('year', 'ring' (x0, y0, x1, y1,
// ...), 'box' (left, bottom, right, top)). Read once per request.
function mapExportAreaShapes($iLayerId)
{
  static $shapes = array();
  if (!isset($shapes[$iLayerId]))
  {
    $shapes[$iLayerId] = array();
    foreach (mapExportLoadAreas($iLayerId) as $area)
    {
      $ring = array();
      foreach ($area['polygon'] as $point)
      {
        if (is_array($point) && count($point) >= 2)
        {
          $ring[] = mapExportMercatorX(floatval($point[0]));
          $ring[] = mapExportMercatorY(floatval($point[1]));
        }
      }
      if (count($ring) < 6)
      {
        continue;
      }
      $xs = array();
      $ys = array();
      for ($i = 0; $i < count($ring); $i += 2)
      {
        $xs[] = $ring[$i];
        $ys[] = $ring[$i + 1];
      }
      $shapes[$iLayerId][] = array('year' => $area['year'], 'ring' => $ring, 'box' => array(min($xs), min($ys), max($xs), max($ys)));
    }
  }
  return $shapes[$iLayerId];
}

// Is the point (mercator) inside the area (even-odd)
function mapExportInShape($iShape, $iX, $iY)
{
  $box = $iShape['box'];
  if ($iX < $box[0] || $iX > $box[2] || $iY < $box[1] || $iY > $box[3])
  {
    return false;
  }
  $ring = $iShape['ring'];
  $count = count($ring);
  $inside = false;
  for ($i = 0, $j = $count - 2; $i < $count; $j = $i, $i += 2)
  {
    $xi = $ring[$i];
    $yi = $ring[$i + 1];
    $xj = $ring[$j];
    $yj = $ring[$j + 1];
    if ((($yi > $iY) != ($yj > $iY)) && ($iX < ($xj - $xi) * ($iY - $yi) / ($yj - $yi) + $xi))
    {
      $inside = !$inside;
    }
  }
  return $inside;
}

// The years of the maps seen in the rectangle (mercator, top > bottom), sorted: at 24 x 24 points the newest area
// there, and the corners of the smaller areas (between the points) that no newer area covers
function mapExportRectYears($iShapes, $iLeft, $iTop, $iRight, $iBottom)
{
  $shapes = array_values(array_filter($iShapes, function ($iShape) use ($iLeft, $iTop, $iRight, $iBottom) {
    return $iShape['box'][0] <= $iRight && $iShape['box'][2] >= $iLeft && $iShape['box'][1] <= $iTop && $iShape['box'][3] >= $iBottom;
  }));
  $years = array();
  if (count($shapes) == 0)
  {
    return array();
  }
  $steps = 24;
  for ($row = 0; $row < $steps; $row++)
  {
    $y = $iTop - ($row + 0.5) * ($iTop - $iBottom) / $steps;
    for ($col = 0; $col < $steps; $col++)
    {
      $x = $iLeft + ($col + 0.5) * ($iRight - $iLeft) / $steps;
      foreach ($shapes as $shape)
      {
        if (mapExportInShape($shape, $x, $y))
        {
          $years[$shape['year']] = true;
          break;
        }
      }
    }
  }
  foreach ($shapes as $index => $shape)
  {
    if (isset($years[$shape['year']]))
    {
      continue;
    }
    for ($i = 0; $i < count($shape['ring']); $i += 2)
    {
      $x = $shape['ring'][$i];
      $y = $shape['ring'][$i + 1];
      if ($x < $iLeft || $x > $iRight || $y < $iBottom || $y > $iTop)
      {
        continue;
      }
      $covered = false;
      for ($newer = 0; $newer < $index && !$covered; $newer++)
      {
        $covered = $shapes[$newer]['year'] > $shape['year'] && mapExportInShape($shapes[$newer], $x, $y);
      }
      if (!$covered)
      {
        $years[$shape['year']] = true;
        break;
      }
    }
  }
  $years = array_keys($years);
  sort($years);
  return $years;
}

// An area counts in the copyright of a page when it is seen (no newer area over it) on at least this much (%) of the
// orienteering map seen on the page (where an area is, not the rest of the map rectangle)
define('MAP_EXPORT_YEAR_MIN_PERCENT', 10);

// The first and the last year of the maps of the copyright of a page (the map on it is the rectangle, mercator, top >
// bottom): the years of the areas seen on at least MAP_EXPORT_YEAR_MIN_PERCENT of the orienteering map seen on the page
// (the newest area at 48 x 48 points, of the points where an area is). Null when no area is seen.
function mapExportRectYearRange($iShapes, $iLeft, $iTop, $iRight, $iBottom)
{
  $shapes = array_values(array_filter($iShapes, function ($iShape) use ($iLeft, $iTop, $iRight, $iBottom) {
    return $iShape['box'][0] <= $iRight && $iShape['box'][2] >= $iLeft && $iShape['box'][1] <= $iTop && $iShape['box'][3] >= $iBottom;
  }));
  if (count($shapes) == 0)
  {
    return null;
  }
  $steps = 48;
  // The points where each area is seen (the shapes are the newest first)
  $seen = array_fill(0, count($shapes), 0);
  for ($row = 0; $row < $steps; $row++)
  {
    $y = $iTop - ($row + 0.5) * ($iTop - $iBottom) / $steps;
    for ($col = 0; $col < $steps; $col++)
    {
      $x = $iLeft + ($col + 0.5) * ($iRight - $iLeft) / $steps;
      foreach ($shapes as $index => $shape)
      {
        if (mapExportInShape($shape, $x, $y))
        {
          $seen[$index]++;
          break;
        }
      }
    }
  }
  $years = array();
  // Of the orienteering map seen on the page
  $minPoints = MAP_EXPORT_YEAR_MIN_PERCENT / 100 * array_sum($seen);
  foreach ($seen as $index => $points)
  {
    if ($points > 0 && $points >= $minPoints - 1e-9)
    {
      $years[] = $shapes[$index]['year'];
    }
  }
  return count($years) == 0 ? null : array(min($years), max($years));
}

// How much of the area of the maps of the layer (0-100) is drawn after the break year, where the areas overlap the
// newest counts: the newest area at 150 x 150 points over all areas. Null when the layer has no areas.
function mapExportNewerPercent($iLayerId, $iBreakYear)
{
  $shapes = mapExportAreaShapes($iLayerId);
  if (count($shapes) == 0)
  {
    return null;
  }
  $boxes = array_column($shapes, 'box');
  return mapExportRectNewerPercent($shapes, min(array_column($boxes, 0)), max(array_column($boxes, 3)),
                                   max(array_column($boxes, 2)), min(array_column($boxes, 1)), $iBreakYear, 150);
}

// How much of the rectangle (mercator, top > bottom) is drawn after the break year (0-100): the newest area at
// $iSteps x $iSteps points. $iOfAll: of the whole rectangle (0 when no point hits an area), else only of the points in
// an area (null when no point hits one).
function mapExportRectNewerPercent($iShapes, $iLeft, $iTop, $iRight, $iBottom, $iBreakYear, $iSteps, $iOfAll = false)
{
  $shapes = array_values(array_filter($iShapes, function ($iShape) use ($iLeft, $iTop, $iRight, $iBottom) {
    return $iShape['box'][0] <= $iRight && $iShape['box'][2] >= $iLeft && $iShape['box'][1] <= $iTop && $iShape['box'][3] >= $iBottom;
  }));
  $covered = 0;
  $newer = 0;
  for ($row = 0; $row < $iSteps && count($shapes) > 0; $row++)
  {
    $y = $iTop - ($row + 0.5) * ($iTop - $iBottom) / $iSteps;
    // Only the areas on the row
    $rowShapes = array_filter($shapes, function ($iShape) use ($y) {
      return $iShape['box'][1] <= $y && $iShape['box'][3] >= $y;
    });
    for ($col = 0; $col < $iSteps; $col++)
    {
      $x = $iLeft + ($col + 0.5) * ($iRight - $iLeft) / $iSteps;
      foreach ($rowShapes as $shape)
      {
        if (mapExportInShape($shape, $x, $y))
        {
          $covered++;
          if ($shape['year'] > $iBreakYear)
          {
            $newer++;
          }
          break;
        }
      }
    }
  }
  if ($iOfAll)
  {
    return round(100 * $newer / ($iSteps * $iSteps), 1);
  }
  return $covered == 0 ? null : round(100 * $newer / $covered, 1);
}

// The first and the last year of all areas of the layer, null when it has none
function mapExportLayerYears($iLayerId)
{
  $years = array_column(mapExportAreaShapes($iLayerId), 'year');
  return count($years) == 0 ? null : array(min($years), max($years));
}

// The years of the maps under the courses of the package, null when no area is there
function mapExportPackageYears($iPackage)
{
  $shapes = mapExportAreaShapes($iPackage['layerId']);
  $years = array();
  foreach ($iPackage['courses'] as $course)
  {
    if (!is_null($course['extent']))
    {
      $e = $course['extent'];
      $years = array_merge($years, mapExportRectYears($shapes, mapExportMercatorX($e['xmin']), mapExportMercatorY($e['ymax']),
                                                      mapExportMercatorX($e['xmax']), mapExportMercatorY($e['ymin'])));
    }
  }
  return count($years) == 0 ? null : array(min($years), max($years));
}

// The polygon of an area from the input (array of [lng, lat], 3-2000 points), null when it is wrong
function mapExportValidPolygon($iPolygon)
{
  if (!is_array($iPolygon) || count($iPolygon) < 3 || count($iPolygon) > 2000)
  {
    return null;
  }
  $polygon = array();
  foreach ($iPolygon as $point)
  {
    if (!is_array($point) || count($point) < 2 || !is_numeric($point[0]) || !is_numeric($point[1]) ||
        abs(floatval($point[0])) > 180 || abs(floatval($point[1])) > 85)
    {
      return null;
    }
    $polygon[] = array(round(floatval($point[0]), 7), round(floatval($point[1]), 7));
  }
  // Without the closing point (the same as the first)
  if (count($polygon) > 3 && $polygon[0] === $polygon[count($polygon) - 1])
  {
    array_pop($polygon);
  }
  return $polygon;
}

// ##########################################################
// # The database                                             #
// ##########################################################

function mapExportPackageFromRow($iRow)
{
  return array(
    'packageId' => intval($iRow['PACKAGE_ID']),
    'title' => $iRow['TITLE'],
    'description' => is_null($iRow['DESCRIPTION']) ? '' : $iRow['DESCRIPTION'],
    'scale' => intval($iRow['MAP_SCALE']),
    'circleMm' => floatval($iRow['CIRCLE_MM']),
    'layerId' => isset($iRow['LAYER_ID']) && !is_null($iRow['LAYER_ID']) ? $iRow['LAYER_ID'] : mapExportLayerId(null),
    'prices' => mapExportValidPrices(json_decode($iRow['PRICES'])),
    'active' => intval($iRow['ACTIVE']) == 1,
    'sortOrder' => intval($iRow['SORT_ORDER']),
    // The group in the shop, a training package without the column (see mapExportHasPackageGroupColumn)
    'group' => mapExportValidPackageGroup(isset($iRow['PACKAGE_GROUP']) ? $iRow['PACKAGE_GROUP'] : null),
    // Printed by the club (see mapExportHasPrintColumns)
    'print' => mapExportValidPrint(array('price' => isset($iRow['PRINT_PRICE']) ? $iRow['PRINT_PRICE'] : null,
                                         'days' => isset($iRow['PRINT_DAYS']) ? $iRow['PRINT_DAYS'] : 7,
                                         'email' => isset($iRow['PRINT_EMAIL']) ? $iRow['PRINT_EMAIL'] : null))
  );
}

$cMAP_EXPORT_COURSE_COLUMNS = "COURSE_ID, PACKAGE_ID, NAME, DIFFICULTY, SOURCE_TYPE, COURSE_LENGTH, CLIMB, CONTROLS, IMAGE_LEFT, IMAGE_TOP, " .
                              "IMAGE_PIXEL_SIZE, IMAGE_WIDTH, IMAGE_HEIGHT, XMIN, YMIN, XMAX, YMAX, SORT_ORDER, COMPLETE";

function mapExportCourseFromRow($iRow)
{
  $controls = is_null($iRow['CONTROLS']) ? array() : json_decode($iRow['CONTROLS'], true);
  // An OCAD course: the origin and the parts (the map exchanges), each with its extent and SVG (see
  // mapExportCourseSvgPart), in CONTROLS
  $svg = null;
  if ($iRow['SOURCE_TYPE'] == 'SVG')
  {
    $svg = is_array($controls) && isset($controls['origin'], $controls['parts']) && is_array($controls['parts']) ? $controls : null;
    $controls = array();
  }
  return array(
    'courseId' => intval($iRow['COURSE_ID']),
    'packageId' => intval($iRow['PACKAGE_ID']),
    'name' => $iRow['NAME'],
    'difficulty' => is_null($iRow['DIFFICULTY']) ? '' : $iRow['DIFFICULTY'],
    'sourceType' => $iRow['SOURCE_TYPE'],
    'length' => is_null($iRow['COURSE_LENGTH']) ? 0 : intval($iRow['COURSE_LENGTH']),
    'climb' => is_null($iRow['CLIMB']) ? 0 : intval($iRow['CLIMB']),
    'controls' => is_array($controls) ? $controls : array(),
    'svg' => $svg,
    // How the course is printed in each scale and paper (OCAD, the admin places the pages and the control
    // descriptions), empty when the server fits the pages
    'layouts' => !is_null($svg) && isset($svg['layouts']) && is_array($svg['layouts']) ? $svg['layouts'] : array(),
    // White areas over the map on all pages (OCAD, Google Mercator)
    'whiteAreas' => !is_null($svg) && isset($svg['whiteAreas']) && is_array($svg['whiteAreas']) ? $svg['whiteAreas'] : array(),
    // The template the course shares with other courses of the package (only for the admin), null when it has none
    'layoutTemplate' => !is_null($svg) && isset($svg['layoutTemplate']) && is_array($svg['layoutTemplate']) ? $svg['layoutTemplate'] : null,
    // The parts of the course, a new map after each map exchange
    'parts' => is_null($svg) ? 1 : max(1, count($svg['parts'])),
    // A relay course (forks, leg variations): the legs and the nodes, so the buyer can choose the teams and the legs
    'relay' => !is_null($svg) && isset($svg['relay']['legs'], $svg['relay']['nodes'])
      ? array('legs' => intval($svg['relay']['legs']), 'nodes' => $svg['relay']['nodes']) : null,
    'image' => is_null($iRow['IMAGE_LEFT']) ? null : array(
      'left' => floatval($iRow['IMAGE_LEFT']),
      'top' => floatval($iRow['IMAGE_TOP']),
      'pixelSize' => floatval($iRow['IMAGE_PIXEL_SIZE']),
      'width' => intval($iRow['IMAGE_WIDTH']),
      'height' => intval($iRow['IMAGE_HEIGHT'])
    ),
    'extent' => is_null($iRow['XMIN']) ? null : array(
      'xmin' => floatval($iRow['XMIN']), 'ymin' => floatval($iRow['YMIN']), 'xmax' => floatval($iRow['XMAX']), 'ymax' => floatval($iRow['YMAX'])
    ),
    'sortOrder' => intval($iRow['SORT_ORDER']),
    'complete' => intval($iRow['COMPLETE']) == 1
  );
}

function mapExportLoadPackage($iPackageId)
{
  $row = sqlFirstRow(sprintf("SELECT * FROM MAP_PACKAGES WHERE PACKAGE_ID = %d", $iPackageId));
  return is_null($row) ? null : mapExportPackageFromRow($row);
}

function mapExportLoadCourse($iCourseId)
{
  global $cMAP_EXPORT_COURSE_COLUMNS;
  $row = sqlFirstRow(sprintf("SELECT " . $cMAP_EXPORT_COURSE_COLUMNS . " FROM MAP_PACKAGE_COURSES WHERE COURSE_ID = %d", $iCourseId));
  return is_null($row) ? null : mapExportCourseFromRow($row);
}

// The packages with their courses, only the active ones and the complete courses for the buyers
function mapExportLoadPackages($iAll)
{
  global $cMAP_EXPORT_COURSE_COLUMNS;
  $packages = array();
  $index = array();
  $result = sqlQueryOrError("SELECT * FROM MAP_PACKAGES" . ($iAll ? "" : " WHERE ACTIVE = 1") . " ORDER BY SORT_ORDER, TITLE, PACKAGE_ID");
  while ($row = \db\mysql_fetch_assoc($result))
  {
    $package = mapExportPackageFromRow($row);
    $package['courses'] = array();
    $index[$package['packageId']] = count($packages);
    $packages[] = $package;
  }
  \db\mysql_free_result($result);
  if (count($packages) > 0)
  {
    $result = sqlQueryOrError("SELECT " . $cMAP_EXPORT_COURSE_COLUMNS . " FROM MAP_PACKAGE_COURSES WHERE PACKAGE_ID IN (" .
                              implode(',', array_keys($index)) . ")" . ($iAll ? "" : " AND COMPLETE = 1") . " ORDER BY SORT_ORDER, NAME, COURSE_ID");
    while ($row = \db\mysql_fetch_assoc($result))
    {
      $course = mapExportCourseFromRow($row);
      // The SVG of an OCAD course is only for the pages, the shared template only for the admin
      unset($course['svg']);
      if (!$iAll)
      {
        unset($course['layoutTemplate']);
      }
      $packages[$index[$course['packageId']]]['courses'][] = $course;
    }
    \db\mysql_free_result($result);
  }
  return $packages;
}

// All columns of the order (the invoice columns only when the patch is run), the Swish payment that paid it
$cMAP_EXPORT_ORDER_SELECT = "SELECT o.*, s.PAYMENT_REFERENCE, s.PAYER_ALIAS " .
                            "FROM MAP_ORDERS o LEFT OUTER JOIN SWISH_PAYMENTS s ON (o.SWISH_PAYMENT_ID = s.PAYMENT_ID) ";

function mapExportOrderFromRow($iRow)
{
  $parameters = json_decode($iRow['PARAMETERS'], true);
  if (!is_array($parameters) || !isset($parameters['items']) || !is_array($parameters['items']))
  {
    $parameters = array('quality' => 'BASE', 'items' => array());
  }
  return array(
    'orderId' => intval($iRow['ORDER_ID']),
    'orderCode' => mapExportOrderCode($iRow['ORDER_ID']),
    'token' => $iRow['ORDER_TOKEN'],
    'packageId' => is_null($iRow['PACKAGE_ID']) ? null : intval($iRow['PACKAGE_ID']),
    'courseId' => is_null($iRow['COURSE_ID']) ? null : intval($iRow['COURSE_ID']),
    'title' => $iRow['TITLE'],
    'parameters' => $parameters,
    'pages' => intval($iRow['PAGES']),
    'copies' => intval($iRow['COPIES']),
    'amount' => round(floatval($iRow['AMOUNT']), 2),
    'status' => $iRow['STATUS'],
    'paidAmount' => round(floatval($iRow['PAID_AMOUNT']), 2),
    'paidDate' => $iRow['PAID_DATE'],
    'swishPaymentId' => $iRow['SWISH_PAYMENT_ID'],
    'paymentReference' => $iRow['PAYMENT_REFERENCE'],
    'payerAlias' => $iRow['PAYER_ALIAS'],
    'downloads' => intval($iRow['DOWNLOADS']),
    'lastDownloadDate' => $iRow['LAST_DOWNLOAD_DATE'],
    'creDate' => $iRow['CRE_DATE'],
    // Paid with an invoice (see mapExportHasInvoiceColumns)
    'paymentMethod' => isset($iRow['PAYMENT_METHOD']) ? $iRow['PAYMENT_METHOD'] : 'SWISH',
    'invoiceEmail' => isset($iRow['INVOICE_EMAIL']) ? $iRow['INVOICE_EMAIL'] : null,
    'invoiceDueDate' => isset($iRow['INVOICE_DUE_DATE']) ? $iRow['INVOICE_DUE_DATE'] : null,
    'invoiceSentDate' => isset($iRow['INVOICE_SENT_DATE']) ? $iRow['INVOICE_SENT_DATE'] : null,
    'linkSentDate' => isset($iRow['LINK_SENT_DATE']) ? $iRow['LINK_SENT_DATE'] : null,
    // Printed by the club (see mapExportHasPrintColumns)
    'delivery' => isset($iRow['DELIVERY']) ? $iRow['DELIVERY'] : 'PDF',
    'printDate' => isset($iRow['PRINT_DATE']) ? $iRow['PRINT_DATE'] : null,
    'printName' => isset($iRow['PRINT_NAME']) ? $iRow['PRINT_NAME'] : null,
    'printPhone' => isset($iRow['PRINT_PHONE']) ? $iRow['PRINT_PHONE'] : null,
    'printMessage' => isset($iRow['PRINT_MESSAGE']) ? $iRow['PRINT_MESSAGE'] : null,
    'printMailSentDate' => isset($iRow['PRINT_MAIL_SENT_DATE']) ? $iRow['PRINT_MAIL_SENT_DATE'] : null,
    // The responsible who prints downloads with the token of the mail (PRINT_TOKEN), not the buyer
    'printAccess' => false
  );
}

// The order, only with its token (null token = an administrator), or the token of the responsible of the printed
// maps (printAccess, the token of the answers is then that token)
function mapExportLoadOrder($iOrderId, $iToken)
{
  global $cMAP_EXPORT_ORDER_SELECT;
  if (!is_null($iToken) && (!is_string($iToken) || preg_match('/^[0-9a-f]{32}$/', $iToken) !== 1))
  {
    return null;
  }
  $withPrint = mapExportHasPrintColumns();
  $row = sqlFirstRow($cMAP_EXPORT_ORDER_SELECT . sprintf("WHERE o.ORDER_ID = %d", $iOrderId) .
                     (is_null($iToken) ? "" : " AND (o.ORDER_TOKEN = '" . $iToken . "'" .
                                                  ($withPrint ? " OR o.PRINT_TOKEN = '" . $iToken . "'" : "") . ")"));
  if (is_null($row))
  {
    return null;
  }
  $order = mapExportOrderFromRow($row);
  if ($withPrint && !is_null($iToken) && $row['ORDER_TOKEN'] !== $iToken)
  {
    $order['printAccess'] = true;
    $order['accessToken'] = $iToken;
  }
  return $order;
}

// What the buyer sees of the order
function mapExportOrderStatus($iOrder)
{
  $items = array();
  foreach ($iOrder['parameters']['items'] as $index => $p)
  {
    $items[] = array('title' => $p['title'], 'paper' => $p['paper'], 'scale' => $p['scale'], 'pages' => $p['pages'], 'copies' => $p['copies'],
                     'amount' => $p['amount'], 'ready' => is_file(mapExportCacheDir() . '/order' . $iOrder['orderId'] . '_' . $iOrder['token'] .
                                                                  '/item' . $index . '.pdf'));
  }
  return array(
    'orderId' => $iOrder['orderId'],
    'orderCode' => $iOrder['orderCode'],
    'token' => isset($iOrder['accessToken']) ? $iOrder['accessToken'] : $iOrder['token'],
    'title' => $iOrder['title'],
    'pages' => $iOrder['pages'],
    'copies' => $iOrder['copies'],
    'amount' => $iOrder['amount'],
    'status' => $iOrder['status'],
    'paidDate' => $iOrder['paidDate'],
    'paymentReference' => $iOrder['paymentReference'],
    'creDate' => $iOrder['creDate'],
    'paymentMethod' => $iOrder['paymentMethod'],
    'invoiceEmail' => $iOrder['invoiceEmail'],
    'invoiceDueDate' => $iOrder['invoiceDueDate'],
    'invoiceSentDate' => $iOrder['invoiceSentDate'],
    // Printed by the club: the buyer can't download, the responsible can (printAccess)
    'delivery' => $iOrder['delivery'],
    'printDate' => $iOrder['printDate'],
    'downloadable' => mapExportCanDownload($iOrder),
    'items' => $items
  );
}

// A package (or one of its courses) that someone has bought, it must be possible to make the PDF again
function mapExportIsBought($iPackageId, $iCourseId)
{
  $result = sqlQueryOrError("SELECT PARAMETERS FROM MAP_ORDERS WHERE STATUS IN ('PAID', 'FREE', 'ADMIN')");
  $bought = false;
  while (!$bought && ($row = \db\mysql_fetch_assoc($result)))
  {
    $parameters = json_decode($row['PARAMETERS'], true);
    foreach (isset($parameters['items']) && is_array($parameters['items']) ? $parameters['items'] : array() as $item)
    {
      if ((!is_null($iPackageId) && isset($item['packageId']) && $item['packageId'] == $iPackageId) ||
          (!is_null($iCourseId) && isset($item['courseId']) && $item['courseId'] == $iCourseId))
      {
        $bought = true;
      }
    }
  }
  \db\mysql_free_result($result);
  return $bought;
}

// Has MAP_ORDERS the columns of the invoices (PAYMENT_METHOD, INVOICE_EMAIL, ..., the last part of
// sportclub_patch_2.8.sql)
function mapExportHasInvoiceColumns()
{
  static $has = null;
  if (is_null($has))
  {
    $result = \db\mysql_query("SHOW COLUMNS FROM MAP_ORDERS LIKE 'LINK_SENT_DATE'");
    $has = $result !== false && \db\mysql_num_rows($result) > 0;
  }
  return $has;
}

// The map can be paid with an invoice: the columns are there and the mails have a sender (GetInvoiceEmailFrom in
// swishKeys.php, the same as the reminders of the invoices)
function mapExportInvoiceEnabled()
{
  return mapExportHasInvoiceColumns() && invoiceSetting('GetInvoiceEmailFrom') != '';
}

// A valid email address (at most 128 characters, no line breaks), null when it isn't
function mapExportValidEmail($iEmail)
{
  $email = is_string($iEmail) ? trim($iEmail) : '';
  return $email != '' && strlen($email) <= 128 && !preg_match('/[\r\n,;<>]/', $email) && filter_var($email, FILTER_VALIDATE_EMAIL)
    ? $email : null;
}

// A plain text mail (UTF-8) from GetInvoiceEmailFrom, with a PDF attached when $iPdf is given, true when it is sent
function mapExportSendMail($iTo, $iSubject, $iText, $iPdfName = null, $iPdf = null)
{
  $from = invoiceSetting('GetInvoiceEmailFrom');
  if ($from == '' || is_null(mapExportValidEmail($iTo)))
  {
    return false;
  }
  $eol = "\r\n";
  $headers = 'From: ' . $from . $eol . 'MIME-Version: 1.0' . $eol;
  if (is_null($iPdf))
  {
    $headers .= 'Content-Type: text/plain; charset=UTF-8' . $eol . 'Content-Transfer-Encoding: 8bit' . $eol;
    $body = $iText;
  }
  else
  {
    $boundary = 'mapExport' . bin2hex(random_bytes(12));
    $headers .= 'Content-Type: multipart/mixed; boundary="' . $boundary . '"' . $eol;
    $name = preg_replace('/[^A-Za-z0-9_.-]+/', '_', $iPdfName);
    $body = '--' . $boundary . $eol .
            'Content-Type: text/plain; charset=UTF-8' . $eol . 'Content-Transfer-Encoding: 8bit' . $eol . $eol .
            $iText . $eol .
            '--' . $boundary . $eol .
            'Content-Type: application/pdf; name="' . $name . '"' . $eol .
            'Content-Transfer-Encoding: base64' . $eol .
            'Content-Disposition: attachment; filename="' . $name . '"' . $eol . $eol .
            chunk_split(base64_encode($iPdf), 76, $eol) .
            '--' . $boundary . '--' . $eol;
  }
  return mail(trim($iTo), encodeMailHeader($iSubject), $body, $headers);
}

// An amount in Swedish, e.g. "1 234,50" or "150"
function mapExportMoneyText($iAmount)
{
  $text = number_format(floatval($iAmount), 2, ',', ' ');
  return substr($text, -3) == ',00' ? substr($text, 0, -3) : $text;
}

// Paid, free, or taken by an administrator (no payment)
// Has MAP_ORDERS the column OAUTH_ID (a database where the last part of sportclub_patch_2.8.sql isn't run has not)
function mapExportHasOAuthColumn()
{
  static $has = null;
  if (is_null($has))
  {
    $result = \db\mysql_query("SHOW COLUMNS FROM MAP_ORDERS LIKE 'OAUTH_ID'");
    $has = $result !== false && \db\mysql_num_rows($result) > 0;
  }
  return $has;
}

// The SQL condition (on the alias o for MAP_ORDERS) for the maps of the person who is logged in, bought with any of
// the logins of the person: the user (Eventor) and every Google/Facebook account linked to the user, or the
// Google/Facebook account without a user. "1 = 0" when nobody is logged in.
function mapExportMyOrdersWhere($iUserId, $iOAuthId)
{
  $userId = intval($iUserId);
  $oauthId = intval($iOAuthId);
  $parts = array();
  if ($userId > 0)
  {
    $parts[] = 'o.USER_ID = ' . $userId;
  }
  if (mapExportHasOAuthColumn())
  {
    if ($userId > 0)
    {
      $parts[] = 'o.OAUTH_ID IN (SELECT a.oauth_id FROM user_oauth a WHERE a.user_id = ' . $userId . ')';
    }
    if ($oauthId > 0)
    {
      $parts[] = 'o.OAUTH_ID = ' . $oauthId;
    }
  }
  return count($parts) == 0 ? '1 = 0' : '(' . implode(' OR ', $parts) . ')';
}

// Has the database the columns of the printed maps (the last part of sportclub_patch_2.8.sql)
// The groups of the packages in the shop: training packages and older ranking events
function mapExportValidPackageGroup($iGroup)
{
  return is_string($iGroup) && in_array($iGroup, array('TRAINING', 'OLD_EVENT'), true) ? $iGroup : 'TRAINING';
}

// MAP_PACKAGES.PACKAGE_GROUP, the last part of sportclub_patch_2.8.sql
function mapExportHasPackageGroupColumn()
{
  static $has = null;
  if (is_null($has))
  {
    $result = \db\mysql_query("SHOW COLUMNS FROM MAP_PACKAGES LIKE 'PACKAGE_GROUP'");
    $has = $result !== false && \db\mysql_num_rows($result) > 0;
  }
  return $has;
}

function mapExportHasPrintColumns()
{
  static $has = null;
  if (is_null($has))
  {
    $result = \db\mysql_query("SHOW COLUMNS FROM MAP_ORDERS LIKE 'PRINT_MAIL_SENT_DATE'");
    $has = $result !== false && \db\mysql_num_rows($result) > 0;
  }
  return $has;
}

// The map printed by the club: the price per runner (null = not printed), the days before the training it must be
// ordered and the responsible who gets the mail of the order
function mapExportValidPrint($iInput)
{
  $input = json_decode(json_encode($iInput), true);
  $price = isset($input['price']) && is_numeric($input['price']) ? max(0, min(100000, round(floatval($input['price']), 2))) : null;
  $days = isset($input['days']) && is_numeric($input['days']) ? max(0, min(90, intval($input['days']))) : 7;
  $email = isset($input['email']) ? mapExportValidEmail($input['email']) : null;
  return array('price' => $price, 'days' => $days, 'email' => is_null($email) ? '' : $email);
}

// Printed only with a price and a responsible
function mapExportPrintOffered($iPrint)
{
  return mapExportHasPrintColumns() && !is_null($iPrint['price']) && $iPrint['email'] != '';
}

// The printed map without a course (the setting MAP_EXPORT_PRINT)
function mapExportGeneralPrint()
{
  global $cMAP_EXPORT_PRINT_SETTING;
  return mapExportValidPrint(getSetting($cMAP_EXPORT_PRINT_SETTING));
}

// What the buyers see of the printed map (not the responsible): the price and the days, null when it isn't printed
function mapExportPublicPrint($iPrint)
{
  return mapExportPrintOffered($iPrint) ? array('price' => $iPrint['price'], 'days' => $iPrint['days']) : null;
}

// The date the printed maps are needed (at least the days of the order from today, at most a year) and who fetches
// them
function mapExportValidPrintInfo($iInput, $iDays)
{
  $print = is_object($iInput) && isset($iInput->print) && is_object($iInput->print) ? $iInput->print : new stdClass();
  $date = isset($print->date) && is_string($print->date) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $print->date) ? $print->date : '';
  if ($date == '' || !checkdate(intval(substr($date, 5, 2)), intval(substr($date, 8, 2)), intval(substr($date, 0, 4))))
  {
    trigger_error('Välj önskat leveransdatum.', E_USER_ERROR);
  }
  $first = date('Y-m-d', strtotime('+' . intval($iDays) . ' days'));
  if ($date < $first)
  {
    trigger_error('Utskrivna kartor beställs minst ' . intval($iDays) . ' dagar före önskat leveransdatum, välj ' . $first . ' eller senare.', E_USER_ERROR);
  }
  if ($date > date('Y-m-d', strtotime('+1 year')))
  {
    trigger_error('Önskat leveransdatum måste vara inom ett år.', E_USER_ERROR);
  }
  $name = mapExportText(isset($print->name) ? $print->name : '', 100);
  if ($name == '')
  {
    trigger_error('Ange namnet på den som hämtar kartorna.', E_USER_ERROR);
  }
  $phone = mapExportText(isset($print->phone) ? $print->phone : '', 32);
  if (preg_match('/^\+?[0-9][0-9 ()-]{5,}$/', $phone) !== 1)
  {
    trigger_error('Ange ett telefonnummer.', E_USER_ERROR);
  }
  return array('date' => $date, 'name' => $name, 'phone' => $phone,
               'message' => mapExportText(isset($print->message) ? $print->message : '', 1000));
}

// The page of the shop on the web site (the link to the PDF in the mail to the responsible): cMAP_EXPORT_SHOP_URL, or
// /shop on the site of GetInvoiceWebUrl (swishKeys.php), '' when unknown
function mapExportShopUrl()
{
  $url = mapExportSetting('cMAP_EXPORT_SHOP_URL', '');
  if (is_string($url) && $url != '')
  {
    return $url;
  }
  $parts = parse_url(invoiceSetting('GetInvoiceWebUrl'));
  return is_array($parts) && isset($parts['scheme'], $parts['host']) && in_array($parts['scheme'], array('http', 'https'), true)
    ? $parts['scheme'] . '://' . $parts['host'] . (isset($parts['port']) ? ':' . intval($parts['port']) : '') . '/shop' : '';
}

// The mail to the responsible of the printed maps (the payment is added when it is sent, sendMapOrderPrintMail)
function mapExportPrintMailText($iOrderId, $iPrintToken, $iValid, $iInfo, $iBuyerEmail)
{
  $eol = "\r\n";
  $code = mapExportOrderCode($iOrderId);
  $text = 'Hej!' . $eol . $eol .
          'Utskrivna kartor är beställda (' . $code . '), de ska vara klara ' . $iInfo['date'] . '.' . $eol . $eol;
  foreach ($iValid['items'] as $item)
  {
    $text .= '- ' . $item['parameters']['title'] . $eol;
  }
  $text .= $eol . 'Belopp: ' . mapExportMoneyText($iValid['amount']) . ' kr' . $eol .
           'Hämtas av: ' . $iInfo['name'] . ', ' . $iInfo['phone'] . ($iBuyerEmail != '' ? ', ' . $iBuyerEmail : '') . $eol;
  if ($iInfo['message'] != '')
  {
    $text .= 'Meddelande: ' . $iInfo['message'] . $eol;
  }
  $url = mapExportShopUrl();
  $text .= $eol . ($url != '' ? 'Ladda ner PDF:erna att skriva ut:' . $eol . $url . '?order=' . intval($iOrderId) . '&token=' . $iPrintToken . $eol . $eol : '') .
           'Köpet finns också under Kartförsäljning på webben (sök ' . $code . ').' . $eol;
  return $text;
}

// Paid, free or taken by an administrator. A printed map only by the responsible (the link of the mail), also when it
// is paid with an invoice that isn't paid yet (it is printed before the training).
function mapExportCanDownload($iOrder)
{
  $paid = in_array($iOrder['status'], array('PAID', 'FREE', 'ADMIN'), true);
  if (isset($iOrder['delivery']) && $iOrder['delivery'] == 'PRINT')
  {
    return !empty($iOrder['printAccess']) &&
           ($paid || ($iOrder['status'] == 'UNPAID' && $iOrder['paymentMethod'] == 'INVOICE' && !is_null($iOrder['invoiceSentDate'])));
  }
  return $paid;
}
?>
