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
//#  - Training packages with courses: IOF XML 3.0 (drawn    #
//#    in purple) or a georeferenced PNG (pieces of it in    #
//#    the database, laid on the map)                        #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-29  PatSjo  Initial version                      #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapExportPdf.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapExportFrame.php");

define('MAP_EXPORT_EARTH_RADIUS', 6378137);
define('MAP_EXPORT_HALF_WORLD', M_PI * MAP_EXPORT_EARTH_RADIUS);
// The colour of the courses (purple)
define('MAP_EXPORT_COURSE_COLOR', '#A626FF');

$cMAP_EXPORT_PAPERS = array('A4', 'A3');
$cMAP_EXPORT_ORIENTATIONS = array('PORTRAIT', 'LANDSCAPE');
$cMAP_EXPORT_QUALITIES = array('BASE', 'GOOD');
// The difficulties (colours) of the courses, the same as in the results
$cMAP_EXPORT_DIFFICULTIES = array('Grön', 'Vit', 'Gul', 'Orange', 'Röd', 'Violett', 'Blå', 'Svart');
$cMAP_EXPORT_PRICES_SETTING = 'MAP_EXPORT_PRICES';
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

// The map in the pixel window [$iPx0, $iPx1) x [$iPy0, $iPy1) of the zoom level, as a true colour GD image on white.
// $iCourseImages are laid on the map (multiplied, as purple print over the map). $iTileCache keeps the tiles that
// the next window also needs ("x,y" => GD image), the caller removes them.
function mapExportRasterWindow($iLayerId, $iZoom, $iPx0, $iPy0, $iPx1, $iPy1, $iCourseImages, &$iTileCache = null)
{
  $width = $iPx1 - $iPx0;
  $height = $iPy1 - $iPy0;
  $image = imagecreatetruecolor($width, $height);
  imagefill($image, 0, 0, imagecolorallocate($image, 255, 255, 255));
  imagealphablending($image, true);
  $tiles = intval(pow(2, $iZoom));
  for ($ty = intval(floor($iPy0 / 256)); $ty * 256 < $iPy1; $ty++)
  {
    for ($tx = intval(floor($iPx0 / 256)); $tx * 256 < $iPx1; $tx++)
    {
      if ($tx < 0 || $ty < 0 || $tx >= $tiles || $ty >= $tiles)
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
      if ($tile === false)
      {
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

// Draws the map of the page on the PDF page, clipped to the map. It is made in strips of whole tile rows (a large map
// is never in memory) that are put together to one image, the tiles exactly at their pixels. Without zlib's
// deflate_init the strips are images of their own, each at its exact place and size with one row more under it (the
// same pixels as the first row of the next strip that is drawn over it), so no thin line is seen between them.
function mapExportDrawMap($iPdfPage, $iLayout, $iPage, $iMetersPerMm, $iLayerId, $iZoom, $iCourseImages)
{
  $resolution = mapExportResolution($iZoom);
  list($px0, $py0, $px1, $py1) = mapExportPixelWindow($iPage, $iZoom);
  $width = $px1 - $px0;
  $mmPerPixel = $resolution / $iMetersPerMm;
  // At most about 6 megapixels in memory (24 MB)
  $rowsPerStrip = max(1, intval(floor(floatval(mapExportSetting('cMAP_EXPORT_STRIP_PIXELS', 6000000)) / ($width * 256))));
  $iPdfPage->add(sprintf("q %s %s %s %s re W n\n", mapExportNumber($iLayout['mapX']), mapExportNumber($iLayout['mapY']),
                         mapExportNumber($iLayout['mapWidth']), mapExportNumber($iLayout['mapHeight'])));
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
      $strip = mapExportRasterWindow($iLayerId, $iZoom, $px0, $stripY0, $px1, $stripY1, $iCourseImages);
      $iPdfPage->addStrip($strip);
      mapExportImageDestroy($strip);
      mapExportReportProgress('map', ++$done, $strips);
    }
    $name = $iPdfPage->endStripImage();
    $iPdfPage->drawImage($name, $x, $y, $width * $mmPerPixel, ($py1 - $py0) * $mmPerPixel);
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
    $strip = mapExportRasterWindow($iLayerId, $iZoom, $px0, $stripY0, $px1, $renderY1, $iCourseImages, $tileCache);
    $name = $iPdfPage->addGdImage($strip);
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
  $iPdfPage->add("Q\n");
}

// The map of the page as a small JPEG (data url) for the preview, with its rectangle in mm on the page
function mapExportPreviewImage($iLayout, $iPage, $iMetersPerMm, $iLayerId, $iCourseImages, $iMaxPixels)
{
  $zoom = intval(mapExportSetting('cMAP_EXPORT_ZOOM_PREVIEW', 15));
  $resolution = mapExportResolution($zoom);
  list($px0, $py0, $px1, $py1) = mapExportPixelWindow($iPage, $zoom);
  $raster = mapExportRasterWindow($iLayerId, $zoom, $px0, $py0, $px1, $py1, $iCourseImages);
  $width = $px1 - $px0;
  $height = $py1 - $py0;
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
    'height' => $height * $resolution / $iMetersPerMm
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

// The course (IOF XML) as SVG on the page, purple multiplied on the map and clipped to the map
function mapExportCourseSvg($iLayout, $iPage, $iMetersPerMm, $iCourse, $iCircleMm)
{
  $controls = $iCourse['controls'];
  if (count($controls) == 0)
  {
    return '';
  }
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
    $svg .= sprintf('<text x="%s" y="%s" font-family="Helvetica, Arial, sans-serif" font-size="%s" text-anchor="middle" stroke="none">%s</text>',
                    $n($tx), $n($ty), $n($symbols['number']), mapExportXml($text));
  }
  return sprintf('<g clip-path="url(#mapClip)"><g style="mix-blend-mode:multiply" fill="%1$s" stroke="%1$s">%2$s</g></g>',
                 MAP_EXPORT_COURSE_COLOR, $svg);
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

// The texts of the frame
function mapExportFrameInfo($iOrder, $iPackage, $iCourse, $iPageIndex, $iPreview)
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
    'pageIndex' => $iPageIndex,
    'cols' => $p['cols'],
    'rows' => $p['rows'],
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

// The SVG of a page: the map (as an image in the preview, drawn in strips in the PDF), the course and the frame
function mapExportPageSvg($iLayout, $iPage, $iMetersPerMm, $iOrder, $iPackage, $iCourse, $iMapImage)
{
  $w = $iLayout['pageWidth'];
  $h = $iLayout['pageHeight'];
  $svg = sprintf('<svg xmlns="http://www.w3.org/2000/svg" width="%1$smm" height="%2$smm" viewBox="0 0 %1$s %2$s">', $w, $h);
  $svg .= sprintf('<defs><clipPath id="mapClip"><rect x="%s" y="%s" width="%s" height="%s"/></clipPath></defs>',
                  mapExportSvgNumber($iLayout['mapX']), mapExportSvgNumber($iLayout['mapY']), mapExportSvgNumber($iLayout['mapWidth']),
                  mapExportSvgNumber($iLayout['mapHeight']));
  if (!is_null($iMapImage))
  {
    $svg .= sprintf('<rect width="%s" height="%s" fill="#ffffff"/>', $w, $h);
    $svg .= sprintf('<image x="%s" y="%s" width="%s" height="%s" preserveAspectRatio="none" clip-path="url(#mapClip)" href="%s"/>',
                    mapExportSvgNumber($iMapImage['x']), mapExportSvgNumber($iMapImage['y']), mapExportSvgNumber($iMapImage['width']),
                    mapExportSvgNumber($iMapImage['height']), $iMapImage['dataUrl']);
  }
  if (!is_null($iCourse) && $iCourse['sourceType'] == 'XML')
  {
    $svg .= mapExportCourseSvg($iLayout, $iPage, $iMetersPerMm, $iCourse, $iPackage['circleMm']);
  }
  $svg .= mapExportFrameSvg($iLayout, mapExportFrameInfo($iOrder, $iPackage, $iCourse, $iPage['index'], !is_null($iMapImage)));
  return $svg . '</svg>';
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
// paper): the PNG as it is drawn, or the controls of IOF XML with the circles and the numbers around them
function mapExportCourseContent($iCourse, $iCircleMm)
{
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
    return array('extent' => array(min($xs), min($ys), max($xs), max($ys)), 'paddingMm' => $iCircleMm * 1.4);
  }
  if (is_null($iCourse['extent']))
  {
    return null;
  }
  $extent = $iCourse['extent'];
  return array('extent' => array(mapExportMercatorX($extent['xmin']), mapExportMercatorY($extent['ymin']), mapExportMercatorX($extent['xmax']),
                                 mapExportMercatorY($extent['ymax'])), 'paddingMm' => 0);
}

// The pages around the course with at least cMAP_EXPORT_COURSE_MARGIN_MM (5 mm) to the edge of the map, as few as
// possible. AUTO tries both orientations. Null when it needs more than cMAP_EXPORT_MAX_COLS across or
// cMAP_EXPORT_MAX_ROWS down.
function mapExportFitCourse($iCourse, $iCircleMm, $iPaper, $iOrientation, $iScale, $iFrameId = null)
{
  $content = mapExportCourseContent($iCourse, $iCircleMm);
  if (is_null($content))
  {
    return null;
  }
  list($x0, $y0, $x1, $y1) = $content['extent'];
  $lat = mapExportLat(($y0 + $y1) / 2);
  $metersPerMm = $iScale / 1000 / cos(deg2rad($lat));
  $margin = floatval(mapExportSetting('cMAP_EXPORT_COURSE_MARGIN_MM', 5)) + $content['paddingMm'];
  $overlap = floatval(mapExportSetting('cMAP_EXPORT_OVERLAP_MM', 10));
  list($maxCols, $maxRows) = mapExportMaxGrid();
  $best = null;
  foreach ($iOrientation == 'AUTO' ? array('PORTRAIT', 'LANDSCAPE') : array($iOrientation) as $orientation)
  {
    $layout = mapExportFrameLayout($iPaper, $orientation, $iFrameId);
    $widthMm = ($x1 - $x0) / $metersPerMm + 2 * $margin;
    $heightMm = ($y1 - $y0) / $metersPerMm + 2 * $margin;
    $cols = max(1, (int) ceil(($widthMm - $overlap) / ($layout['mapWidth'] - $overlap) - 1e-9));
    $rows = max(1, (int) ceil(($heightMm - $overlap) / ($layout['mapHeight'] - $overlap) - 1e-9));
    // The space that is left, the larger the better when the pages are as many
    $space = min(($layout['mapWidth'] + ($cols - 1) * ($layout['mapWidth'] - $overlap)) - $widthMm,
                 ($layout['mapHeight'] + ($rows - 1) * ($layout['mapHeight'] - $overlap)) - $heightMm);
    if ($cols <= $maxCols && $rows <= $maxRows && (is_null($best) || $cols * $rows < $best['cols'] * $best['rows'] ||
                                       ($cols * $rows == $best['cols'] * $best['rows'] && $space > $best['space'])))
    {
      $best = array('orientation' => $orientation, 'cols' => $cols, 'rows' => $rows, 'space' => $space,
                    'lng' => mapExportLng(($x0 + $x1) / 2), 'lat' => mapExportLat(($y0 + $y1) / 2));
    }
  }
  return $best;
}

// At most this many pages across and down
function mapExportMaxGrid()
{
  return array(max(1, intval(mapExportSetting('cMAP_EXPORT_MAX_COLS', 3))), max(1, intval(mapExportSetting('cMAP_EXPORT_MAX_ROWS', 3))));
}

// How much of each page has the map (0-1), the part of the tiles of the zoom level that are on the server
function mapExportCoverage($iLayerId, $iZoom, $iPages)
{
  $coverage = array();
  $tiles = intval(pow(2, $iZoom));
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
        if ($file != '' && is_file($file))
        {
          $found++;
        }
      }
    }
    $coverage[] = $count == 0 ? 0 : round($found / $count, 3);
  }
  return $coverage;
}

// One item of the order checked, with what the server decides (the pages of a course, the zoom level, the price).
// Has 'error' when something is wrong, so the quote can tell it for each item.
function mapExportCheckItem($iInput, $iQuality)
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
  // One of the scales, or the scale of the training package
  $scales = mapExportSetting('cMAP_EXPORT_SCALES', array(10000));
  if (!is_null($package) && !in_array($package['scale'], $scales, true))
  {
    $scales[] = $package['scale'];
  }
  $p['scale'] = is_numeric($value('scale')) ? intval($value('scale')) : (is_null($package) ? 0 : $package['scale']);
  if (!in_array($p['scale'], $scales, true))
  {
    return array('error' => 'Välj en av skalorna 1:' . implode(', 1:', array_map('mapExportThousands', $scales)) . '.');
  }

  list($maxCols, $maxRows) = mapExportMaxGrid();
  if (!is_null($course))
  {
    // The pages around the course, decided here
    $fit = mapExportFitCourse($course, $package['circleMm'], $p['paper'], $orientation, $p['scale'], $p['frame']);
    if (is_null($fit))
    {
      return array('error' => 'Banan får inte plats på ' . $maxCols . ' × ' . $maxRows . ' sidor ' . $p['paper'] . ' i 1:' . mapExportThousands($p['scale']) . '.');
    }
    $p['orientation'] = $fit['orientation'];
    $p['cols'] = $fit['cols'];
    $p['rows'] = $fit['rows'];
    $p['lng'] = $fit['lng'];
    $p['lat'] = $fit['lat'];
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
  $pages = $p['cols'] * $p['rows'];
  $amount = mapExportPrice($prices, $iQuality, $p['paper'], $pages, $p['copies']);
  if (is_null($amount))
  {
    return array('error' => mapExportQualityName($iQuality) . ' på ' . $p['paper'] . ' säljs inte.');
  }
  $p['zoom'] = mapExportZoom($iQuality, $p['scale'], $p['lat']);
  $p['amount'] = $amount;
  $p['pages'] = $pages;

  // Every page must have something of the map in the quality (the best zoom level is often not everywhere)
  $layout = mapExportFrameLayout($p['paper'], $p['orientation'], $p['frame']);
  $grid = mapExportGrid($layout, $p['scale'], $p['lng'], $p['lat'], $p['cols'], $p['rows']);
  $coverage = mapExportCoverage($p['layerId'], $p['zoom'], $grid['pages']);
  $item = array('parameters' => $p, 'package' => $package, 'course' => $course, 'amount' => $amount, 'pages' => $pages,
                'copies' => $p['copies'], 'coverage' => $coverage);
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
  $order = array('quality' => $quality, 'items' => array(), 'amount' => 0, 'pages' => 0, 'copies' => 0);
  foreach ($iInput->items as $input)
  {
    $item = mapExportCheckItem($input, $quality);
    $order['items'][] = $item;
    if (!isset($item['error']))
    {
      $order['amount'] = round($order['amount'] + $item['amount'], 2);
      $order['pages'] += $item['pages'];
      $order['copies'] += $item['copies'];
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
  return $what . ', ' . $iItem['pages'] . ($iItem['pages'] == 1 ? ' sida ' : ' sidor ') . $p['paper'] .
         ($p['orientation'] == 'LANDSCAPE' ? ' liggande' : ' stående') . ', 1:' . mapExportThousands($p['scale']) . ', ' .
         mapExportStrToLower(mapExportQualityName($p['quality'])) . ', ' . mapExportCopies($iItem['copies']);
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
    $names[] = (is_null($item['course']) ? 'Karta' : $item['course']['name']) . ' ' . $p['paper'] . ' 1:' . mapExportThousands($p['scale']);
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
    'paidAmount' => $iOrder['status'] == 'PAID' ? $p['amount'] : 0,
    'paidDate' => isset($iOrder['paidDate']) ? $iOrder['paidDate'] : null,
    'payerAlias' => isset($iOrder['payerAlias']) ? $iOrder['payerAlias'] : null,
    'creDate' => $iOrder['creDate']
  );
}

// The preview of all pages of all items as SVG
function mapExportPreview($iOrder)
{
  $order = array('orderId' => 0, 'parameters' => mapExportOrderParameters($iOrder), 'status' => $iOrder['amount'] > 0 ? 'UNPAID' : 'FREE',
                 'creDate' => date('Y-m-d H:i:s'));
  $result = array();
  foreach ($iOrder['items'] as $index => $item)
  {
    $itemOrder = mapExportItemOrder($order, $index);
    $p = $item['parameters'];
    $layout = mapExportFrameLayout($p['paper'], $p['orientation'], $p['frame']);
    $grid = mapExportGrid($layout, $p['scale'], $p['lng'], $p['lat'], $p['cols'], $p['rows']);
    $courseImages = mapExportCourseOverview($item['course']);
    $pages = array();
    foreach ($grid['pages'] as $page)
    {
      $image = mapExportPreviewImage($layout, $page, $grid['metersPerMm'], $p['layerId'], $courseImages, 900);
      $pages[] = mapExportPageSvg($layout, $page, $grid['metersPerMm'], $itemOrder, $item['package'], $item['course'], $image);
    }
    $result[] = array('title' => $p['title'], 'landscape' => $p['orientation'] == 'LANDSCAPE', 'pages' => $pages);
  }
  return $result;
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
  $grid = mapExportGrid($layout, $p['scale'], $p['lng'], $p['lat'], $p['cols'], $p['rows']);
  return array('package' => $package, 'course' => $course, 'layout' => $layout, 'grid' => $grid);
}

// Makes one page of the PDF of an item and saves it (the page and its images) in the folder of the order, so a large
// map can be made one page per request. Nothing is done when the page is already made.
function mapExportRenderPage($iItemOrder, $iPageIndex, $iContext = null)
{
  $dir = mapExportOrderDir($iItemOrder);
  $file = $dir . '/item' . intval($iItemOrder['itemIndex']) . '_page' . intval($iPageIndex) . '.ser';
  if (is_file($file) || is_file(mapExportPdfFile($iItemOrder)))
  {
    return;
  }
  $context = is_null($iContext) ? mapExportOrderContext($iItemOrder) : $iContext;
  if (!isset($context['grid']['pages'][$iPageIndex]))
  {
    trigger_error('Sidan finns inte.', E_USER_ERROR);
  }
  $p = $iItemOrder['parameters'];
  $page = $context['grid']['pages'][$iPageIndex];
  $layout = $context['layout'];
  $pdfPage = new MapExportPdfPage($layout['pageWidth'], $layout['pageHeight'], $dir);
  mapExportDrawMap($pdfPage, $layout, $page, $context['grid']['metersPerMm'], mapExportLayerId(isset($p['layerId']) ? $p['layerId'] : null),
                   $p['zoom'], mapExportCourseChunks($context['course']));
  $svg = new MapExportSvg($pdfPage);
  $svg->draw(mapExportPageSvg($layout, $page, $context['grid']['metersPerMm'], $iItemOrder, $context['package'], $context['course'], null));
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
    foreach ($context['grid']['pages'] as $page)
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
    'sortOrder' => intval($iRow['SORT_ORDER'])
  );
}

$cMAP_EXPORT_COURSE_COLUMNS = "COURSE_ID, PACKAGE_ID, NAME, DIFFICULTY, SOURCE_TYPE, COURSE_LENGTH, CLIMB, CONTROLS, IMAGE_LEFT, IMAGE_TOP, " .
                              "IMAGE_PIXEL_SIZE, IMAGE_WIDTH, IMAGE_HEIGHT, XMIN, YMIN, XMAX, YMAX, SORT_ORDER, COMPLETE";

function mapExportCourseFromRow($iRow)
{
  $controls = is_null($iRow['CONTROLS']) ? array() : json_decode($iRow['CONTROLS'], true);
  return array(
    'courseId' => intval($iRow['COURSE_ID']),
    'packageId' => intval($iRow['PACKAGE_ID']),
    'name' => $iRow['NAME'],
    'difficulty' => is_null($iRow['DIFFICULTY']) ? '' : $iRow['DIFFICULTY'],
    'sourceType' => $iRow['SOURCE_TYPE'],
    'length' => is_null($iRow['COURSE_LENGTH']) ? 0 : intval($iRow['COURSE_LENGTH']),
    'climb' => is_null($iRow['CLIMB']) ? 0 : intval($iRow['CLIMB']),
    'controls' => is_array($controls) ? $controls : array(),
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
      $packages[$index[$course['packageId']]]['courses'][] = $course;
    }
    \db\mysql_free_result($result);
  }
  return $packages;
}

$cMAP_EXPORT_ORDER_SELECT = "SELECT o.ORDER_ID, o.ORDER_TOKEN, o.PACKAGE_ID, o.COURSE_ID, o.TITLE, o.PARAMETERS, o.PAGES, o.COPIES, o.AMOUNT, " .
                            "  o.STATUS, o.PAID_AMOUNT, o.PAID_DATE, o.SWISH_PAYMENT_ID, o.DOWNLOADS, o.LAST_DOWNLOAD_DATE, o.CRE_DATE, " .
                            "  s.PAYMENT_REFERENCE, s.PAYER_ALIAS " .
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
    'creDate' => $iRow['CRE_DATE']
  );
}

// The order, only with its token (null token = an administrator)
function mapExportLoadOrder($iOrderId, $iToken)
{
  global $cMAP_EXPORT_ORDER_SELECT;
  if (!is_null($iToken) && (!is_string($iToken) || preg_match('/^[0-9a-f]{32}$/', $iToken) !== 1))
  {
    return null;
  }
  $row = sqlFirstRow($cMAP_EXPORT_ORDER_SELECT . sprintf("WHERE o.ORDER_ID = %d", $iOrderId) .
                     (is_null($iToken) ? "" : " AND o.ORDER_TOKEN = '" . $iToken . "'"));
  return is_null($row) ? null : mapExportOrderFromRow($row);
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
    'token' => $iOrder['token'],
    'title' => $iOrder['title'],
    'pages' => $iOrder['pages'],
    'copies' => $iOrder['copies'],
    'amount' => $iOrder['amount'],
    'status' => $iOrder['status'],
    'paidDate' => $iOrder['paidDate'],
    'paymentReference' => $iOrder['paymentReference'],
    'creDate' => $iOrder['creDate'],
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

// Paid, free, or taken by an administrator (no payment)
function mapExportCanDownload($iOrder)
{
  return in_array($iOrder['status'], array('PAID', 'FREE', 'ADMIN'), true);
}
?>
