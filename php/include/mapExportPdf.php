<?php
//############################################################
//# File:    mapExportPdf.php                                #
//# Created: 2026-11-29                                      #
//# Author:  Patrik Sjokvist                                 #
//# -------------------------------------------------------- #
//# A small PDF writer for the map export (no library        #
//# needed, PHP 7.4 and later with GD and zlib):             #
//#  - MapExportPdfPage   the content of one page, with its  #
//#                       images, fonts and graphic states   #
//#  - MapExportSvg       draws SVG (the frame, the courses) #
//#                       on a page, the subset Inkscape and #
//#                       the map export write: g, path,     #
//#                       rect, circle, ellipse, line,       #
//#                       polyline, polygon, text, tspan,    #
//#                       image (data url png/jpeg),         #
//#                       clipPath, transform, style,        #
//#                       opacity and mix-blend-mode         #
//#                       multiply. The units are mm.        #
//#  - mapExportWritePdf  writes the pages to a file, the    #
//#                       images are copied from files so    #
//#                       a large map never is in memory     #
//#  - tiling patterns for the vector maps (the area         #
//#    structures, e.g. the dots of rough open land)         #
//#  - layers (optional content) the reader can show and     #
//#    hide, e.g. the base maps and the course               #
//#  - georeferenced pages (ISO 32000 geospatial, a viewport #
//#    over the map in EPSG:3857), for GPS apps and GIS      #
//# The text is Helvetica (one of the standard fonts of PDF, #
//# nothing is embedded) in Windows-1252, å ä ö work.        #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-29  PatSjo  Initial version                      #
//# 2026-11-30  PatSjo  Tiling patterns (vector maps)        #
//# 2026-12-02  PatSjo  Colour key masks (OpenStreetMap)     #
//# 2026-12-04  PatSjo  Layers and georeferenced pages       #
//############################################################

// Frees a GD image, only needed before PHP 8 (imagedestroy is deprecated in PHP 8.5)
function mapExportImageDestroy($iImage)
{
  if (PHP_MAJOR_VERSION < 8)
  {
    imagedestroy($iImage);
  }
}

// Points per mm
define('MAP_EXPORT_PT_PER_MM', 72 / 25.4);

// The widths of the characters of Helvetica and Helvetica-Bold (1/1000 of the font size), Windows-1252 code 32-255
function mapExportFontWidths($iBold)
{
  static $widths = array();
  $key = $iBold ? 'bold' : 'normal';
  if (isset($widths[$key]))
  {
    return $widths[$key];
  }
  $normal = array(
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, // 32-47
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, // 48-63
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, // 64-79
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, // 80-95
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, // 96-111
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 350, // 112-127
    556, 350, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350, // 128-143
    350, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 350, 500, 667, // 144-159
    278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, // 160-175
    400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611, // 176-191
    667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, // 192-207
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, // 208-223
    556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, // 224-239
    556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500  // 240-255
  );
  $bold = array(
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, // 32-47
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, // 48-63
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, // 64-79
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, // 80-95
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, // 96-111
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 350, // 112-127
    556, 350, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350, // 128-143
    350, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 350, 500, 667, // 144-159
    278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333, // 160-175
    400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611, // 176-191
    722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, // 192-207
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, // 208-223
    556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278, // 224-239
    611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556  // 240-255
  );
  $widths[$key] = $iBold ? $bold : $normal;
  return $widths[$key];
}

// The standard fonts of PDF that are used
function mapExportFonts()
{
  return array('F1' => 'Helvetica', 'F2' => 'Helvetica-Bold', 'F3' => 'Helvetica-Oblique', 'F4' => 'Helvetica-BoldOblique');
}

// UTF-8 to Windows-1252 (the encoding of the standard fonts), characters that are missing become ?
function mapExportToWinAnsi($iText)
{
  if (function_exists('mb_convert_encoding'))
  {
    return mb_convert_encoding($iText, 'Windows-1252', 'UTF-8');
  }
  if (function_exists('iconv'))
  {
    $text = @iconv('UTF-8', 'Windows-1252//TRANSLIT', $iText);
    if ($text !== false)
    {
      return $text;
    }
  }
  return preg_replace('/[^\x20-\x7E]/', '?', $iText);
}

// The width of the text (UTF-8) in the units of the font size
function mapExportTextWidth($iText, $iFontSize, $iBold)
{
  $widths = mapExportFontWidths($iBold);
  $text = mapExportToWinAnsi($iText);
  $sum = 0;
  $length = strlen($text);
  for ($i = 0; $i < $length; $i++)
  {
    $code = ord($text[$i]);
    $sum += $code >= 32 ? $widths[$code - 32] : 0;
  }
  return $sum * $iFontSize / 1000;
}

function mapExportPdfString($iText)
{
  return '(' . strtr($iText, array('\\' => '\\\\', '(' => '\\(', ')' => '\\)', "\r" => '\\r', "\n" => '\\n')) . ')';
}

// A text string of PDF (e.g. the name of a layer) from UTF-8: UTF-16BE with its byte order mark, any character works
function mapExportPdfTextString($iText)
{
  $text = false;
  if (function_exists('mb_convert_encoding'))
  {
    $text = mb_convert_encoding($iText, 'UTF-16BE', 'UTF-8');
  }
  elseif (function_exists('iconv'))
  {
    $text = @iconv('UTF-8', 'UTF-16BE', $iText);
  }
  return $text === false ? mapExportPdfString(mapExportToWinAnsi($iText)) : '<FEFF' . strtoupper(bin2hex($text)) . '>';
}

// EPSG:3857 (WGS 84 / Pseudo-Mercator, the projection of the tiles) as WKT, the coordinate system of a georeferenced page
define('MAP_EXPORT_EPSG_3857_WKT',
       'PROJCS["WGS 84 / Pseudo-Mercator",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,' .
       'AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],' .
       'UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]],PROJECTION["Mercator_1SP"],' .
       'PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],' .
       'UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],' .
       'EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs"],' .
       'AUTHORITY["EPSG","3857"]]');

// The viewport (/VP) of a georeferenced page (see MapExportPdfPage::setGeoreference), ISO 32000 geospatial: the map
// rectangle on the page and the latitude and longitude of its corners (lower left, upper left, upper right, lower
// right, as the unit square of LPTS), in the coordinate system $iGcsId (EPSG:3857, so the map is linear in it)
function mapExportViewport($iPage, $iGcsId)
{
  $g = $iPage->georef;
  $k = MAP_EXPORT_PT_PER_MM;
  $degrees = function ($iValue) {
    return rtrim(rtrim(sprintf('%.9F', $iValue), '0'), '.');
  };
  $points = array($g['south'], $g['west'], $g['north'], $g['west'], $g['north'], $g['east'], $g['south'], $g['east']);
  return sprintf('[<< /Type /Viewport /BBox [%s %s %s %s] /Name (Map) /Measure << /Type /Measure /Subtype /GEO ' .
                 '/Bounds [0 0 0 1 1 1 1 0] /LPTS [0 0 0 1 1 1 1 0] /GPTS [%s] /GCS %d 0 R /PDU [/M /SQM /DEG] >> >>]',
                 mapExportNumber($g['x'] * $k), mapExportNumber(($iPage->heightMm - $g['y'] - $g['height']) * $k),
                 mapExportNumber(($g['x'] + $g['width']) * $k), mapExportNumber(($iPage->heightMm - $g['y']) * $k),
                 implode(' ', array_map($degrees, $points)), $iGcsId);
}

function mapExportNumber($iValue)
{
  $text = rtrim(rtrim(number_format($iValue, 4, '.', ''), '0'), '.');
  return $text === '-0' || $text === '' ? '0' : $text;
}

// A number with 10 significant digits (e.g. the scale of a matrix, where 4 decimals are too few)
function mapExportPreciseNumber($iValue)
{
  if ($iValue == 0)
  {
    return '0';
  }
  $decimals = max(0, min(14, 9 - intval(floor(log10(abs($iValue))))));
  $text = rtrim(rtrim(number_format($iValue, $decimals, '.', ''), '0'), '.');
  return $text === '-0' || $text === '' ? '0' : $text;
}

// Two matrices (a b c d e f) after each other: first $iFirst, then $iThen
function mapExportMatrixMultiply($iFirst, $iThen)
{
  list($a1, $b1, $c1, $d1, $e1, $f1) = $iFirst;
  list($a2, $b2, $c2, $d2, $e2, $f2) = $iThen;
  return array($a1 * $a2 + $b1 * $c2, $a1 * $b2 + $b1 * $d2, $c1 * $a2 + $d1 * $c2, $c1 * $b2 + $d1 * $d2,
               $e1 * $a2 + $f1 * $c2 + $e2, $e1 * $b2 + $f1 * $d2 + $f2);
}

// The colour key mask of an RGB image (the pixels of exactly the colour 0xRRGGBB aren't painted), '' for null
function mapExportColorKeyMask($iColorKey)
{
  if (is_null($iColorKey))
  {
    return '';
  }
  $r = ($iColorKey >> 16) & 0xFF;
  $g = ($iColorKey >> 8) & 0xFF;
  $b = $iColorKey & 0xFF;
  return sprintf(' /Mask [%d %d %d %d %d %d]', $r, $r, $g, $g, $b, $b);
}

// The content of one page. The coordinates of the content are in mm with y down (as SVG), the page sets it up.
class MapExportPdfPage
{
  public $widthMm;
  public $heightMm;
  public $content = '';
  // name => array('dict' => '/Width ...', 'file' => the data, 'smask' => name of the mask image or null)
  public $images = array();
  // name => dict
  public $extGStates = array();
  // name => base font
  public $fonts = array();
  // name => array('key' => the id of the pattern, 'dict' => '/BBox ...', 'content' => the operators of one cell)
  public $patterns = array();
  // Form XObjects shared by the pages of the PDF (the vector tiles, see form): name => array('key', 'bbox', 'content',
  // 'patterns' => name => array('dict', 'content'), 'extGStates' => name => dict)
  public $forms = array();
  // Temporary files of the images, deleted when the PDF is written
  public $tempFiles = array();
  // The layers (optional content) the reader can show and hide: key => the name in the reader, in the order of the
  // list of layers in the reader (see defineLayers)
  public $layerNames = array();
  // The layers drawn on the page: key => the name of its property in the content
  public $layers = array();
  // The map rectangle on the page (mm) and the longitude and latitude of its edges, null = not georeferenced
  public $georef = null;
  private $tempDir;

  public function __construct($iWidthMm, $iHeightMm, $iTempDir)
  {
    $this->widthMm = $iWidthMm;
    $this->heightMm = $iHeightMm;
    $this->tempDir = $iTempDir;
    $k = MAP_EXPORT_PT_PER_MM;
    // mm with y down
    $this->content = sprintf("%s 0 0 %s 0 %s cm\n", mapExportNumber($k), mapExportNumber(-$k), mapExportNumber($iHeightMm * $k));
  }

  public function add($iOperators)
  {
    $this->content .= $iOperators;
  }

  // Puts operators in at a place of the content (strlen of the content then), e.g. under what is drawn after it
  public function insert($iAt, $iOperators)
  {
    $this->content = substr($this->content, 0, $iAt) . $iOperators . substr($this->content, $iAt);
  }

  // The layers that can be drawn on the page (key => the name in the reader), in the order of the list in the reader.
  // Only the layers that something is drawn in are in the PDF.
  public function defineLayers($iNames)
  {
    $this->layerNames = $iNames;
  }

  // The operators that begin a layer (one of defineLayers), '' when there is no such layer. Everything up to
  // endLayer() is in it, as q and Q they must be in pairs. A layer can be begun several times on the page.
  public function beginLayer($iKey)
  {
    if (!isset($this->layerNames[$iKey]))
    {
      return '';
    }
    if (!isset($this->layers[$iKey]))
    {
      $this->layers[$iKey] = 'OC' . (count($this->layers) + 1);
    }
    return '/OC /' . $this->layers[$iKey] . " BDC\n";
  }

  public function endLayer($iKey)
  {
    return isset($this->layerNames[$iKey]) ? "EMC\n" : '';
  }

  // The map is the rectangle ($iX, $iY, $iWidth, $iHeight in mm) on the page, its edges are at the longitudes $iWest
  // and $iEast and the latitudes $iSouth and $iNorth, the map between them is linear in EPSG:3857 (Web Mercator)
  public function setGeoreference($iX, $iY, $iWidth, $iHeight, $iWest, $iSouth, $iEast, $iNorth)
  {
    $this->georef = array('x' => $iX, 'y' => $iY, 'width' => $iWidth, 'height' => $iHeight, 'west' => $iWest, 'south' => $iSouth,
                          'east' => $iEast, 'north' => $iNorth);
  }

  // Helvetica, bold and/or italic (oblique, the same widths)
  public function font($iBold, $iItalic = false)
  {
    $name = 'F' . (1 + ($iBold ? 1 : 0) + ($iItalic ? 2 : 0));
    $fonts = mapExportFonts();
    $this->fonts[$name] = $fonts[$name];
    return $name;
  }

  // A graphic state for the opacity and the blend mode
  public function extGState($iFillOpacity, $iStrokeOpacity, $iBlend)
  {
    $dict = '/Type /ExtGState';
    if ($iFillOpacity < 1)
    {
      $dict .= ' /ca ' . mapExportNumber($iFillOpacity);
    }
    if ($iStrokeOpacity < 1)
    {
      $dict .= ' /CA ' . mapExportNumber($iStrokeOpacity);
    }
    if ($iBlend == 'multiply')
    {
      $dict .= ' /BM /Multiply';
    }
    $name = array_search($dict, $this->extGStates, true);
    if ($name === false)
    {
      $name = 'GS' . (count($this->extGStates) + 1);
      $this->extGStates[$name] = $dict;
    }
    return $name;
  }

  // A tiling pattern (coloured) of one cell of $iWidth x $iHeight in pattern space, $iMatrix maps pattern space to the
  // default space of the page (points, y up). The same key gives the same pattern. Returns its name.
  public function pattern($iKey, $iWidth, $iHeight, $iMatrix, $iOperators)
  {
    foreach ($this->patterns as $name => $pattern)
    {
      if ($pattern['key'] === $iKey)
      {
        return $name;
      }
    }
    $name = 'P' . (count($this->patterns) + 1);
    $this->patterns[$name] = array(
      'key' => $iKey,
      'dict' => sprintf('/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 %1$s %2$s] /XStep %1$s /YStep %2$s /Matrix [%3$s]',
                        mapExportPreciseNumber($iWidth), mapExportPreciseNumber($iHeight), implode(' ', array_map('mapExportPreciseNumber', $iMatrix))),
      'content' => $iOperators
    );
    return $name;
  }

  // A Form XObject (drawn with "/name Do"): the same key is the same form on every page of the PDF, written once
  // (mapExportWritePdf), e.g. a vector tile that several pages show. $iBBox: array(x0, y0, x1, y1) in its space,
  // $iPatterns: name => array('dict', 'content') and $iExtGStates: name => dict, its own resources. Returns its name.
  public function form($iKey, $iBBox, $iContent, $iPatterns = array(), $iExtGStates = array())
  {
    foreach ($this->forms as $name => $form)
    {
      if ($form['key'] === $iKey)
      {
        return $name;
      }
    }
    $name = 'Fx' . (count($this->forms) + 1);
    $this->forms[$name] = array('key' => $iKey, 'bbox' => $iBBox, 'content' => $iContent, 'patterns' => $iPatterns, 'extGStates' => $iExtGStates);
    return $name;
  }

  private function tempFile($iData)
  {
    $file = tempnam($this->tempDir, 'mxi');
    if ($file === false || file_put_contents($file, $iData) === false)
    {
      trigger_error('Kunde inte skriva en temporär fil i ' . $this->tempDir . '.', E_USER_ERROR);
    }
    $this->tempFiles[] = $file;
    return $file;
  }

  private function addImageObject($iDict, $iData, $iSmask = null)
  {
    $name = 'Im' . (count($this->images) + 1);
    $this->images[$name] = array('dict' => $iDict, 'file' => $this->tempFile($iData), 'smask' => $iSmask);
    return $name;
  }

  // One large image made of strips of the same width (top to bottom), so a large map never is in memory and is still
  // one image in the PDF: a PDF reader scales every image by itself, two images side by side can be off by a pixel
  // on the screen. The pixel rows of the PNG of each strip go on in one compressed stream (as PNG with predictors).
  private $strip = null;

  // Can the strips be one image (zlib with deflate_init, PHP 7.0 and later)
  public static function canJoinStrips()
  {
    return function_exists('deflate_init') && function_exists('deflate_add') && function_exists('gzuncompress');
  }

  public function beginStripImage($iWidth)
  {
    $file = tempnam($this->tempDir, 'mxs');
    $handle = $file === false ? false : fopen($file, 'wb');
    $deflate = deflate_init(ZLIB_ENCODING_DEFLATE, array('level' => 6));
    if ($handle === false || $deflate === false)
    {
      trigger_error('Kunde inte skriva en temporär fil i ' . $this->tempDir . '.', E_USER_ERROR);
    }
    $this->tempFiles[] = $file;
    $this->strip = array('file' => $file, 'handle' => $handle, 'deflate' => $deflate, 'width' => $iWidth, 'height' => 0);
  }

  // The next strip (a GD true colour image, no alpha) under the previous
  public function addStrip($iImage)
  {
    ob_start();
    imagesavealpha($iImage, false);
    imageinterlace($iImage, false);
    // Not compressed, it is unpacked here and compressed in the stream
    imagepng($iImage, null, 0);
    $info = mapExportPngInfo(ob_get_clean());
    if (is_null($info) || $info['colorType'] != 2 || $info['bitDepth'] != 8 || $info['interlace'] != 0 || $info['width'] != $this->strip['width'])
    {
      trigger_error('En remsa av kartan blev en oväntad PNG.', E_USER_ERROR);
    }
    $rows = gzuncompress($info['idat']);
    $rowLength = 1 + 3 * $info['width'];
    // The filter of the first row is from a row of zeros above it, in the stream the row above is the last row of
    // the previous strip: the first row without a filter
    $rows = mapExportUnfilterFirstRow(substr($rows, 0, $rowLength), 3) . substr($rows, $rowLength);
    fwrite($this->strip['handle'], deflate_add($this->strip['deflate'], $rows, ZLIB_NO_FLUSH));
    $this->strip['height'] += $info['height'];
  }

  // The image of the strips, returns its name. The colour $iColorKey (0xRRGGBB, null = none) is transparent.
  public function endStripImage($iColorKey = null)
  {
    fwrite($this->strip['handle'], deflate_add($this->strip['deflate'], '', ZLIB_FINISH));
    fclose($this->strip['handle']);
    $name = 'Im' . (count($this->images) + 1);
    $this->images[$name] = array(
      'dict' => sprintf('/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode ' .
                        '/DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns %d >>',
                        $this->strip['width'], $this->strip['height'], $this->strip['width']) . mapExportColorKeyMask($iColorKey),
      'file' => $this->strip['file'],
      'smask' => null
    );
    // Nothing of it is saved with the page (it is serialized)
    $this->strip = null;
    return $name;
  }

  // A GD image (true colour, no alpha) as an image of the page, compressed as PNG (lossless). The colour $iColorKey
  // (0xRRGGBB, null = none) is transparent.
  public function addGdImage($iImage, $iColorKey = null)
  {
    ob_start();
    imagesavealpha($iImage, false);
    imageinterlace($iImage, false);
    imagepng($iImage, null, 6);
    $png = ob_get_clean();
    return $this->addPngData($png, false, $iColorKey);
  }

  // A PNG as an image of the page. The data of a PNG with RGB or gray (no alpha, no palette) goes straight into
  // the PDF, the others are decoded with GD. Returns the name of the image. $iColorKey (0xRRGGBB) is transparent in an
  // RGB PNG.
  public function addPngData($iPng, $iKeepAlpha = true, $iColorKey = null)
  {
    $info = mapExportPngInfo($iPng);
    if (!is_null($info) && $info['interlace'] == 0 && $info['bitDepth'] == 8 && ($info['colorType'] == 2 || $info['colorType'] == 0))
    {
      $colors = $info['colorType'] == 2 ? 3 : 1;
      $dict = sprintf('/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /%s /BitsPerComponent 8 ' .
                      '/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors %d /BitsPerComponent 8 /Columns %d >>',
                      $info['width'], $info['height'], $colors == 3 ? 'DeviceRGB' : 'DeviceGray', $colors, $info['width']) .
              ($colors == 3 ? mapExportColorKeyMask($iColorKey) : '');
      return $this->addImageObject($dict, $info['idat']);
    }
    $image = @imagecreatefromstring($iPng);
    if ($image === false)
    {
      return null;
    }
    $name = $this->addGdImageWithAlpha($image, $iKeepAlpha);
    mapExportImageDestroy($image);
    return $name;
  }

  // A small GD image with its alpha (e.g. a logo), every pixel is read so keep it small
  public function addGdImageWithAlpha($iImage, $iKeepAlpha = true)
  {
    $width = imagesx($iImage);
    $height = imagesy($iImage);
    if (!imageistruecolor($iImage))
    {
      imagepalettetotruecolor($iImage);
    }
    $rgb = '';
    $alpha = '';
    $hasAlpha = false;
    for ($y = 0; $y < $height; $y++)
    {
      for ($x = 0; $x < $width; $x++)
      {
        $color = imagecolorat($iImage, $x, $y);
        $a = ($color >> 24) & 0x7F;
        $opacity = $a == 0 ? 255 : (int) round((127 - $a) * 255 / 127);
        if ($opacity < 255)
        {
          $hasAlpha = true;
        }
        if ($iKeepAlpha)
        {
          $rgb .= chr(($color >> 16) & 0xFF) . chr(($color >> 8) & 0xFF) . chr($color & 0xFF);
        }
        else
        {
          // On white
          $rgb .= chr(255 - (int) round((255 - (($color >> 16) & 0xFF)) * $opacity / 255)) .
                  chr(255 - (int) round((255 - (($color >> 8) & 0xFF)) * $opacity / 255)) .
                  chr(255 - (int) round((255 - ($color & 0xFF)) * $opacity / 255));
        }
        $alpha .= chr($opacity);
      }
    }
    $smask = null;
    if ($iKeepAlpha && $hasAlpha)
    {
      $smask = $this->addImageObject(sprintf('/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode',
                                             $width, $height), gzcompress($alpha, 6));
    }
    return $this->addImageObject(sprintf('/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode',
                                         $width, $height), gzcompress($rgb, 6), $smask);
  }

  public function addJpegData($iJpeg)
  {
    $size = @getimagesizefromstring($iJpeg);
    if ($size === false)
    {
      return null;
    }
    $channels = isset($size['channels']) ? intval($size['channels']) : 3;
    $colorSpace = $channels == 1 ? 'DeviceGray' : ($channels == 4 ? 'DeviceCMYK' : 'DeviceRGB');
    return $this->addImageObject(sprintf('/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /%s /BitsPerComponent 8 /Filter /DCTDecode%s',
                                         $size[0], $size[1], $colorSpace, $channels == 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''), $iJpeg);
  }

  // Draws the image in the rectangle (mm)
  public function drawImage($iName, $iX, $iY, $iWidth, $iHeight)
  {
    $this->add($this->imageOperators($iName, $iX, $iY, $iWidth, $iHeight));
  }

  // The operators that draw the image in the rectangle (mm)
  public function imageOperators($iName, $iX, $iY, $iWidth, $iHeight)
  {
    return sprintf("q %s 0 0 %s %s %s cm /%s Do Q\n",
                   mapExportNumber($iWidth), mapExportNumber(-$iHeight), mapExportNumber($iX), mapExportNumber($iY + $iHeight), $iName);
  }

  public function deleteTempFiles()
  {
    foreach ($this->tempFiles as $file)
    {
      @unlink($file);
    }
    $this->tempFiles = array();
  }
}

// A filtered PNG row (the filter byte and the bytes) without its filter, as when the row above is zeros: Up is
// None, Paeth is Sub (its prediction is the byte to the left), Average is half the byte to the left
function mapExportUnfilterFirstRow($iRow, $iBytesPerPixel)
{
  $type = ord($iRow[0]);
  $row = substr($iRow, 1);
  if ($type == 0 || $type == 2)
  {
    return "\0" . $row;
  }
  $length = strlen($row);
  for ($i = $iBytesPerPixel; $i < $length; $i++)
  {
    $left = ord($row[$i - $iBytesPerPixel]);
    $row[$i] = chr((ord($row[$i]) + ($type == 3 ? $left >> 1 : $left)) & 0xFF);
  }
  return "\0" . $row;
}

// The parts of a PNG, null when it isn't a PNG
function mapExportPngInfo($iPng)
{
  if (strlen($iPng) < 33 || substr($iPng, 0, 8) != "\x89PNG\r\n\x1a\n")
  {
    return null;
  }
  $info = array('idat' => '');
  $position = 8;
  $length = strlen($iPng);
  while ($position + 8 <= $length)
  {
    $chunkLength = unpack('N', substr($iPng, $position, 4))[1];
    $type = substr($iPng, $position + 4, 4);
    $data = substr($iPng, $position + 8, $chunkLength);
    if ($type == 'IHDR')
    {
      $header = unpack('Nwidth/Nheight/CbitDepth/CcolorType/Ccompression/Cfilter/Cinterlace', $data);
      $info['width'] = $header['width'];
      $info['height'] = $header['height'];
      $info['bitDepth'] = $header['bitDepth'];
      $info['colorType'] = $header['colorType'];
      $info['interlace'] = $header['interlace'];
    }
    elseif ($type == 'IDAT')
    {
      $info['idat'] .= $data;
    }
    elseif ($type == 'tRNS')
    {
      // Transparency, decoded with GD
      $info['colorType'] = -1;
    }
    elseif ($type == 'IEND')
    {
      break;
    }
    $position += 12 + $chunkLength;
  }
  return isset($info['width']) ? $info : null;
}

// Writes the pages as a PDF file
function mapExportWritePdf($iFile, $iPages, $iTitle)
{
  $handle = fopen($iFile, 'wb');
  if ($handle === false)
  {
    trigger_error('Kunde inte skapa PDF-filen.', E_USER_ERROR);
  }
  $offsets = array();
  $position = 0;
  $write = function ($iText) use ($handle, &$position) {
    fwrite($handle, $iText);
    $position += strlen($iText);
  };
  $nextId = 1;
  $catalogId = $nextId++;
  $pagesId = $nextId++;
  $infoId = $nextId++;
  $fontIds = array();
  foreach (mapExportFonts() as $name => $baseFont)
  {
    $fontIds[$name] = $nextId++;
  }
  // The layers drawn on any page (key => the name in the reader), in the order of defineLayers
  $definedLayers = array();
  $usedLayers = array();
  $georeferenced = false;
  foreach ($iPages as $page)
  {
    $definedLayers += $page->layerNames;
    $usedLayers += $page->layers;
    $georeferenced = $georeferenced || !is_null($page->georef);
  }
  $layerNames = array_intersect_key($definedLayers, $usedLayers);
  $layerIds = array();
  foreach ($layerNames as $key => $layerName)
  {
    $layerIds[$key] = $nextId++;
  }
  $gcsId = $georeferenced ? $nextId++ : 0;

  // 1.7 with the extension of Adobe for the geospatial measure (/Subtype /GEO), 1.5 for the layers
  $write("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n");
  $beginObject = function ($iId) use (&$offsets, &$position, $write) {
    $offsets[$iId] = $position;
    $write($iId . " 0 obj\n");
  };

  foreach (mapExportFonts() as $name => $baseFont)
  {
    $beginObject($fontIds[$name]);
    $write('<< /Type /Font /Subtype /Type1 /BaseFont /' . $baseFont . " /Encoding /WinAnsiEncoding >>\nendobj\n");
  }
  foreach ($layerNames as $key => $layerName)
  {
    $beginObject($layerIds[$key]);
    $write('<< /Type /OCG /Name ' . mapExportPdfTextString($layerName) . " >>\nendobj\n");
  }
  if ($georeferenced)
  {
    $beginObject($gcsId);
    $write('<< /Type /PROJCS /EPSG 3857 /WKT ' . mapExportPdfString(MAP_EXPORT_EPSG_3857_WKT) . " >>\nendobj\n");
  }

  $pageIds = array();
  // The forms written (key => id), shared by the pages
  $formIds = array();
  foreach ($iPages as $page)
  {
    $imageIds = array();
    foreach ($page->images as $name => $image)
    {
      $imageIds[$name] = $nextId++;
    }
    $pageFormIds = array();
    foreach ($page->forms as $name => $form)
    {
      if (!isset($formIds[$form['key']]))
      {
        $formResources = '';
        if (count($form['patterns']) > 0)
        {
          $formResources .= ' /Pattern <<';
          foreach ($form['patterns'] as $patternName => $pattern)
          {
            $patternId = $nextId++;
            $data = gzcompress($pattern['content'], 6);
            $beginObject($patternId);
            $write('<< ' . $pattern['dict'] . ' /Resources << >> /Filter /FlateDecode /Length ' . strlen($data) . " >>\nstream\n" . $data .
                   "\nendstream\nendobj\n");
            $formResources .= ' /' . $patternName . ' ' . $patternId . ' 0 R';
          }
          $formResources .= ' >>';
        }
        if (count($form['extGStates']) > 0)
        {
          $formResources .= ' /ExtGState <<';
          foreach ($form['extGStates'] as $stateName => $dict)
          {
            $formResources .= ' /' . $stateName . ' << ' . $dict . ' >>';
          }
          $formResources .= ' >>';
        }
        $formIds[$form['key']] = $nextId++;
        $data = gzcompress($form['content'], 6);
        $beginObject($formIds[$form['key']]);
        $write('<< /Type /XObject /Subtype /Form /BBox [' . implode(' ', array_map('mapExportPreciseNumber', $form['bbox'])) . '] /Resources <<' .
               $formResources . ' >> /Filter /FlateDecode /Length ' . strlen($data) . " >>\nstream\n" . $data . "\nendstream\nendobj\n");
      }
      $pageFormIds[$name] = $formIds[$form['key']];
    }
    foreach ($page->images as $name => $image)
    {
      $size = filesize($image['file']);
      $beginObject($imageIds[$name]);
      $write('<< ' . $image['dict'] . (is_null($image['smask']) ? '' : ' /SMask ' . $imageIds[$image['smask']] . ' 0 R') .
             ' /Length ' . $size . " >>\nstream\n");
      $source = fopen($image['file'], 'rb');
      while (!feof($source))
      {
        $data = fread($source, 1048576);
        if ($data === false || $data === '')
        {
          break;
        }
        $write($data);
      }
      fclose($source);
      $write("\nendstream\nendobj\n");
    }
    $patternIds = array();
    foreach ($page->patterns as $name => $pattern)
    {
      $patternIds[$name] = $nextId++;
      $data = gzcompress($pattern['content'], 6);
      $beginObject($patternIds[$name]);
      $write('<< ' . $pattern['dict'] . ' /Resources << >> /Filter /FlateDecode /Length ' . strlen($data) . " >>\nstream\n" . $data .
             "\nendstream\nendobj\n");
    }
    $contentId = $nextId++;
    $content = gzcompress($page->content, 6);
    $beginObject($contentId);
    $write('<< /Filter /FlateDecode /Length ' . strlen($content) . " >>\nstream\n" . $content . "\nendstream\nendobj\n");

    $resources = '/ProcSet [/PDF /Text /ImageB /ImageC]';
    if (count($page->fonts) > 0)
    {
      $resources .= ' /Font <<';
      foreach ($page->fonts as $name => $baseFont)
      {
        $resources .= ' /' . $name . ' ' . $fontIds[$name] . ' 0 R';
      }
      $resources .= ' >>';
    }
    if (count($imageIds) + count($pageFormIds) > 0)
    {
      $resources .= ' /XObject <<';
      foreach ($imageIds + $pageFormIds as $name => $id)
      {
        $resources .= ' /' . $name . ' ' . $id . ' 0 R';
      }
      $resources .= ' >>';
    }
    if (count($patternIds) > 0)
    {
      $resources .= ' /Pattern <<';
      foreach ($patternIds as $name => $id)
      {
        $resources .= ' /' . $name . ' ' . $id . ' 0 R';
      }
      $resources .= ' >>';
    }
    if (count($page->extGStates) > 0)
    {
      $resources .= ' /ExtGState <<';
      foreach ($page->extGStates as $name => $dict)
      {
        $resources .= ' /' . $name . ' << ' . $dict . ' >>';
      }
      $resources .= ' >>';
    }
    if (count($page->layers) > 0)
    {
      $resources .= ' /Properties <<';
      foreach ($page->layers as $key => $property)
      {
        $resources .= ' /' . $property . ' ' . $layerIds[$key] . ' 0 R';
      }
      $resources .= ' >>';
    }
    $pageId = $nextId++;
    $beginObject($pageId);
    $write(sprintf("<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %s %s] /Contents %d 0 R /Resources << %s >>%s >>\nendobj\n",
                   $pagesId,
                   mapExportNumber($page->widthMm * MAP_EXPORT_PT_PER_MM),
                   mapExportNumber($page->heightMm * MAP_EXPORT_PT_PER_MM),
                   $contentId,
                   $resources,
                   is_null($page->georef) ? '' : ' /VP ' . mapExportViewport($page, $gcsId)));
    $pageIds[] = $pageId;
    $page->deleteTempFiles();
  }

  $beginObject($pagesId);
  $write('<< /Type /Pages /Kids [' . implode(' ', array_map(function ($iId) {
    return $iId . ' 0 R';
  }, $pageIds)) . '] /Count ' . count($pageIds) . " >>\nendobj\n");
  $beginObject($infoId);
  $write('<< /Title ' . mapExportPdfString(mapExportToWinAnsi($iTitle)) . ' /Producer (sportclub) /CreationDate (D:' . date('YmdHis') . ") >>\nendobj\n");
  $catalog = '/Type /Catalog /Pages ' . $pagesId . ' 0 R';
  if (count($layerIds) > 0)
  {
    $ocgs = implode(' ', array_map(function ($iId) {
      return $iId . ' 0 R';
    }, $layerIds));
    $catalog .= ' /OCProperties << /OCGs [' . $ocgs . '] /D << /Order [' . $ocgs . '] /ON [' . $ocgs . '] >> >>';
  }
  if ($georeferenced)
  {
    $catalog .= ' /Extensions << /ADBE << /BaseVersion /1.7 /ExtensionLevel 3 >> >>';
  }
  $beginObject($catalogId);
  $write('<< ' . $catalog . " >>\nendobj\n");

  $xref = $position;
  $write("xref\n0 " . $nextId . "\n0000000000 65535 f \n");
  for ($id = 1; $id < $nextId; $id++)
  {
    $write(sprintf("%010d 00000 n \n", isset($offsets[$id]) ? $offsets[$id] : 0));
  }
  $write("trailer\n<< /Size " . $nextId . ' /Root ' . $catalogId . ' 0 R /Info ' . $infoId . " 0 R >>\nstartxref\n" . $xref . "\n%%EOF\n");
  fclose($handle);
}

// ##########################################################
// # SVG on a PDF page                                       #
// ##########################################################

class MapExportSvg
{
  private $page;
  private $clipPaths = array();
  // name => PDF operators (mm of the page) drawn where the SVG has <g data-pdf-insert="name"/> (see setInsert)
  private $inserts = array();
  private static $namedColors = array(
    'black' => array(0, 0, 0), 'white' => array(255, 255, 255), 'red' => array(255, 0, 0), 'green' => array(0, 128, 0),
    'blue' => array(0, 0, 255), 'yellow' => array(255, 255, 0), 'gray' => array(128, 128, 128), 'grey' => array(128, 128, 128),
    'purple' => array(128, 0, 128), 'magenta' => array(255, 0, 255), 'fuchsia' => array(255, 0, 255), 'orange' => array(255, 165, 0),
    'silver' => array(192, 192, 192), 'navy' => array(0, 0, 128), 'maroon' => array(128, 0, 0), 'olive' => array(128, 128, 0),
    'lime' => array(0, 255, 0), 'teal' => array(0, 128, 128), 'aqua' => array(0, 255, 255), 'cyan' => array(0, 255, 255),
    'darkgray' => array(169, 169, 169), 'darkgrey' => array(169, 169, 169), 'lightgray' => array(211, 211, 211),
    'lightgrey' => array(211, 211, 211), 'brown' => array(165, 42, 42)
  );

  public function __construct($iPage)
  {
    $this->page = $iPage;
  }

  // PDF operators drawn where the SVG has <g data-pdf-insert="$iName"/> (at the top level of the SVG of the page, so
  // in mm of the page), e.g. the colours of the map over the lower purple of the course (mapExportDrawMap)
  public function setInsert($iName, $iOperators)
  {
    $this->inserts[$iName] = $iOperators;
  }

  // Draws the SVG document (a string with <svg>, the units of the user space are mm on the page)
  public function draw($iSvg)
  {
    $document = new DOMDocument();
    $previous = libxml_use_internal_errors(true);
    $loaded = $document->loadXML($iSvg, LIBXML_NONET);
    libxml_clear_errors();
    libxml_use_internal_errors($previous);
    if (!$loaded || is_null($document->documentElement))
    {
      trigger_error('Felaktig SVG i kartexporten.', E_USER_ERROR);
    }
    $this->clipPaths = array();
    foreach ($document->getElementsByTagName('clipPath') as $clipPath)
    {
      if ($clipPath->hasAttribute('id'))
      {
        $this->clipPaths[$clipPath->getAttribute('id')] = $clipPath;
      }
    }
    $root = $document->documentElement;
    $this->page->add("q\n");
    // A viewBox that isn't in mm of the page (e.g. an Inkscape drawing), scaled to width/height in mm
    if ($root->hasAttribute('viewBox') && $root->hasAttribute('width') && $root->hasAttribute('height'))
    {
      $viewBox = $this->numbers($root->getAttribute('viewBox'));
      $width = $this->length($root->getAttribute('width'));
      $height = $this->length($root->getAttribute('height'));
      $x = $root->hasAttribute('x') ? $this->length($root->getAttribute('x')) : 0;
      $y = $root->hasAttribute('y') ? $this->length($root->getAttribute('y')) : 0;
      if (count($viewBox) == 4 && $viewBox[2] > 0 && $viewBox[3] > 0)
      {
        $sx = $width / $viewBox[2];
        $sy = $height / $viewBox[3];
        $this->page->add(sprintf("%s 0 0 %s %s %s cm\n", mapExportNumber($sx), mapExportNumber($sy),
                                 mapExportNumber($x - $viewBox[0] * $sx), mapExportNumber($y - $viewBox[1] * $sy)));
      }
    }
    $this->children($root, $this->defaultStyle());
    $this->page->add("Q\n");
  }

  private function defaultStyle()
  {
    return array(
      'fill' => array(0, 0, 0), 'fill-opacity' => 1, 'stroke' => null, 'stroke-opacity' => 1, 'stroke-width' => 1,
      'stroke-linecap' => 'butt', 'stroke-linejoin' => 'miter', 'stroke-miterlimit' => 4, 'stroke-dasharray' => null,
      'fill-rule' => 'nonzero', 'opacity' => 1, 'font-size' => 4, 'font-weight' => 'normal', 'font-style' => 'normal', 'text-anchor' => 'start',
      'mix-blend-mode' => 'normal', 'display' => 'inline', 'visibility' => 'visible', 'dominant-baseline' => 'auto'
    );
  }

  private function children($iElement, $iStyle)
  {
    foreach ($iElement->childNodes as $child)
    {
      if ($child->nodeType == XML_ELEMENT_NODE)
      {
        $this->element($child, $iStyle);
      }
    }
  }

  private function element($iElement, $iParentStyle)
  {
    $name = $iElement->localName;
    if (in_array($name, array('defs', 'clipPath', 'title', 'desc', 'metadata', 'style', 'mask', 'pattern', 'linearGradient', 'radialGradient', 'symbol', 'marker'), true))
    {
      return;
    }
    if ($iElement->hasAttribute('data-pdf-insert'))
    {
      $insert = $iElement->getAttribute('data-pdf-insert');
      if (isset($this->inserts[$insert]))
      {
        $this->page->add($this->inserts[$insert]);
      }
      return;
    }
    $style = $this->style($iElement, $iParentStyle);
    if ($style['display'] == 'none')
    {
      return;
    }
    $groupOpacity = $style['opacity'];
    // The opacity of a group is given to everything in it (not exact where things overlap, good enough)
    $style['opacity'] = 1;
    $style['fill-opacity'] *= $groupOpacity;
    $style['stroke-opacity'] *= $groupOpacity;

    // data-pdf-layer="key": the element is in the layer (see MapExportPdfPage::defineLayers)
    $layer = $iElement->getAttribute('data-pdf-layer');
    if ($layer != '')
    {
      $this->page->add($this->page->beginLayer($layer));
    }
    $this->page->add("q\n");
    if ($iElement->hasAttribute('transform'))
    {
      $this->page->add($this->transform($iElement->getAttribute('transform')));
    }
    if ($iElement->hasAttribute('clip-path') && preg_match('/url\(\s*#([^)\s]+)\s*\)/', $iElement->getAttribute('clip-path'), $match) &&
        isset($this->clipPaths[$match[1]]))
    {
      $clip = '';
      $evenOdd = false;
      foreach ($this->clipPaths[$match[1]]->childNodes as $clipChild)
      {
        if ($clipChild->nodeType == XML_ELEMENT_NODE)
        {
          $clip .= $this->shapePath($clipChild);
          // clip-rule="evenodd": holes in the clip (e.g. cut in the frame)
          $evenOdd = $evenOdd || $clipChild->getAttribute('clip-rule') == 'evenodd';
        }
      }
      if ($clip != '')
      {
        $this->page->add($clip . ($evenOdd ? "W* n\n" : "W n\n"));
      }
    }
    if ($style['mix-blend-mode'] != 'normal' && $name == 'g')
    {
      $this->page->add('/' . $this->page->extGState(1, 1, $style['mix-blend-mode']) . " gs\n");
    }

    switch ($name)
    {
      case 'svg':
        // An svg in the svg (e.g. a logo): its viewBox in x, y, width and height (xMidYMid meet)
        $this->page->add($this->viewport($iElement));
        $this->children($iElement, $style);
        break;
      case 'g':
      case 'a':
      case 'switch':
        $this->children($iElement, $style);
        break;
      case 'text':
        if ($style['visibility'] != 'hidden')
        {
          $this->text($iElement, $style);
        }
        break;
      case 'image':
        if ($style['visibility'] != 'hidden')
        {
          $this->image($iElement, $style);
        }
        break;
      default:
        if ($style['visibility'] != 'hidden')
        {
          $path = $this->shapePath($iElement);
          if ($path != '')
          {
            $this->paint($path, $style, in_array($name, array('line', 'polyline'), true));
          }
        }
    }
    $this->page->add("Q\n");
    if ($layer != '')
    {
      $this->page->add($this->page->endLayer($layer));
    }
  }

  // The style of the element, the attributes and the style attribute over the inherited
  private function style($iElement, $iParentStyle)
  {
    $style = $iParentStyle;
    // Not inherited
    $style['opacity'] = 1;
    $style['mix-blend-mode'] = 'normal';
    $style['display'] = 'inline';
    $properties = array();
    foreach (array_keys($this->defaultStyle()) as $property)
    {
      if ($iElement->hasAttribute($property))
      {
        $properties[$property] = trim($iElement->getAttribute($property));
      }
    }
    if ($iElement->hasAttribute('font-family'))
    {
      $properties['font-family'] = $iElement->getAttribute('font-family');
    }
    if ($iElement->hasAttribute('style'))
    {
      foreach (explode(';', $iElement->getAttribute('style')) as $declaration)
      {
        $parts = explode(':', $declaration, 2);
        if (count($parts) == 2)
        {
          $properties[strtolower(trim($parts[0]))] = trim($parts[1]);
        }
      }
    }
    foreach ($properties as $property => $value)
    {
      if ($value === 'inherit')
      {
        continue;
      }
      switch ($property)
      {
        case 'fill':
        case 'stroke':
          $style[$property] = $this->color($value);
          if ($property == 'fill' && $value != 'none' && is_null($style[$property]))
          {
            // A gradient or a pattern, drawn grey
            $style[$property] = array(128, 128, 128);
          }
          break;
        case 'fill-opacity':
        case 'stroke-opacity':
        case 'opacity':
          $style[$property] = $style[$property] * max(0, min(1, floatval($value)));
          if ($property == 'opacity')
          {
            $style[$property] = max(0, min(1, floatval($value)));
          }
          break;
        case 'stroke-width':
        case 'stroke-miterlimit':
          $style[$property] = $this->length($value);
          break;
        case 'font-size':
          $style[$property] = $this->length($value);
          break;
        case 'stroke-dasharray':
          $style[$property] = $value == 'none' ? null : $this->numbers($value);
          break;
        case 'font-weight':
          $style[$property] = in_array($value, array('bold', 'bolder', '600', '700', '800', '900'), true) ? 'bold' : 'normal';
          break;
        case 'font-style':
          $style[$property] = in_array(strtolower($value), array('italic', 'oblique'), true) ? 'italic' : 'normal';
          break;
        case 'stroke-linecap':
        case 'stroke-linejoin':
        case 'fill-rule':
        case 'text-anchor':
        case 'mix-blend-mode':
        case 'display':
        case 'visibility':
        case 'dominant-baseline':
          $style[$property] = strtolower($value);
          break;
      }
    }
    return $style;
  }

  private function color($iValue)
  {
    $value = strtolower(trim($iValue));
    if ($value == 'none' || $value == 'transparent' || $value == '')
    {
      return null;
    }
    if (preg_match('/^#([0-9a-f])([0-9a-f])([0-9a-f])$/', $value, $match))
    {
      return array(hexdec($match[1] . $match[1]), hexdec($match[2] . $match[2]), hexdec($match[3] . $match[3]));
    }
    if (preg_match('/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/', $value, $match))
    {
      return array(hexdec($match[1]), hexdec($match[2]), hexdec($match[3]));
    }
    if (preg_match('/^rgba?\(\s*([\d.]+)(%?)\s*,\s*([\d.]+)(%?)\s*,\s*([\d.]+)(%?)/', $value, $match))
    {
      return array(
        (int) round($match[2] == '%' ? floatval($match[1]) * 2.55 : floatval($match[1])),
        (int) round($match[4] == '%' ? floatval($match[3]) * 2.55 : floatval($match[3])),
        (int) round($match[6] == '%' ? floatval($match[5]) * 2.55 : floatval($match[5]))
      );
    }
    if (isset(self::$namedColors[$value]))
    {
      return self::$namedColors[$value];
    }
    return null;
  }

  // A length in mm (the user units), pt/px/cm/in are converted (px as 96 dpi, as Inkscape)
  private function length($iValue)
  {
    if (!preg_match('/^\s*([-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?)\s*([a-z%]*)/i', $iValue, $match))
    {
      return 0;
    }
    $number = floatval($match[1]);
    switch (strtolower($match[2]))
    {
      case 'pt':
        return $number * 25.4 / 72;
      case 'px':
        return $number * 25.4 / 96;
      case 'cm':
        return $number * 10;
      case 'in':
        return $number * 25.4;
      default:
        return $number;
    }
  }

  private function numbers($iValue)
  {
    preg_match_all('/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/', $iValue, $matches);
    return array_map('floatval', $matches[0]);
  }

  private function transform($iValue)
  {
    $operators = '';
    preg_match_all('/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/', $iValue, $matches, PREG_SET_ORDER);
    foreach ($matches as $match)
    {
      $n = $this->numbers($match[2]);
      $m = null;
      switch ($match[1])
      {
        case 'matrix':
          if (count($n) == 6)
          {
            $m = $n;
          }
          break;
        case 'translate':
          $m = array(1, 0, 0, 1, isset($n[0]) ? $n[0] : 0, isset($n[1]) ? $n[1] : 0);
          break;
        case 'scale':
          $sx = isset($n[0]) ? $n[0] : 1;
          $m = array($sx, 0, 0, isset($n[1]) ? $n[1] : $sx, 0, 0);
          break;
        case 'rotate':
          $a = deg2rad(isset($n[0]) ? $n[0] : 0);
          $cos = cos($a);
          $sin = sin($a);
          if (count($n) >= 3)
          {
            $operators .= sprintf("1 0 0 1 %s %s cm\n", mapExportNumber($n[1]), mapExportNumber($n[2]));
            $operators .= sprintf("%s %s %s %s 0 0 cm\n", mapExportNumber($cos), mapExportNumber($sin), mapExportNumber(-$sin), mapExportNumber($cos));
            $m = array(1, 0, 0, 1, -$n[1], -$n[2]);
          }
          else
          {
            $m = array($cos, $sin, -$sin, $cos, 0, 0);
          }
          break;
        case 'skewX':
          $m = array(1, 0, tan(deg2rad(isset($n[0]) ? $n[0] : 0)), 1, 0, 0);
          break;
        case 'skewY':
          $m = array(1, tan(deg2rad(isset($n[0]) ? $n[0] : 0)), 0, 1, 0, 0);
          break;
      }
      if (!is_null($m))
      {
        $operators .= implode(' ', array_map('mapExportNumber', $m)) . " cm\n";
      }
    }
    return $operators;
  }

  private function viewport($iElement)
  {
    if (!$iElement->hasAttribute('viewBox') || !$iElement->hasAttribute('width') || !$iElement->hasAttribute('height'))
    {
      return '';
    }
    $viewBox = $this->numbers($iElement->getAttribute('viewBox'));
    $width = $this->length($iElement->getAttribute('width'));
    $height = $this->length($iElement->getAttribute('height'));
    if (count($viewBox) != 4 || $viewBox[2] <= 0 || $viewBox[3] <= 0 || $width <= 0 || $height <= 0)
    {
      return '';
    }
    $x = $this->attribute($iElement, 'x');
    $y = $this->attribute($iElement, 'y');
    $sx = $width / $viewBox[2];
    $sy = $height / $viewBox[3];
    $aspect = $iElement->hasAttribute('preserveAspectRatio') ? trim($iElement->getAttribute('preserveAspectRatio')) : 'xMidYMid meet';
    if ($aspect != 'none')
    {
      $scale = min($sx, $sy);
      $x += ($width - $viewBox[2] * $scale) / 2;
      $y += ($height - $viewBox[3] * $scale) / 2;
      $sx = $scale;
      $sy = $scale;
    }
    return sprintf("%s 0 0 %s %s %s cm\n", mapExportNumber($sx), mapExportNumber($sy),
                   mapExportNumber($x - $viewBox[0] * $sx), mapExportNumber($y - $viewBox[1] * $sy));
  }

  private function attribute($iElement, $iName, $iDefault = 0)
  {
    return $iElement->hasAttribute($iName) ? $this->length($iElement->getAttribute($iName)) : $iDefault;
  }

  // The path operators of a shape, '' when it isn't a shape
  private function shapePath($iElement)
  {
    $n = 'mapExportNumber';
    switch ($iElement->localName)
    {
      case 'rect':
        $x = $this->attribute($iElement, 'x');
        $y = $this->attribute($iElement, 'y');
        $width = $this->attribute($iElement, 'width');
        $height = $this->attribute($iElement, 'height');
        if ($width <= 0 || $height <= 0)
        {
          return '';
        }
        $rx = $this->attribute($iElement, 'rx', -1);
        $ry = $this->attribute($iElement, 'ry', -1);
        if ($rx < 0 && $ry < 0)
        {
          return sprintf("%s %s %s %s re\n", $n($x), $n($y), $n($width), $n($height));
        }
        $rx = $rx < 0 ? $ry : $rx;
        $ry = $ry < 0 ? $rx : $ry;
        $rx = min($rx, $width / 2);
        $ry = min($ry, $height / 2);
        $d = sprintf('M%F,%F H%F A%F,%F 0 0 1 %F,%F V%F A%F,%F 0 0 1 %F,%F H%F A%F,%F 0 0 1 %F,%F V%F A%F,%F 0 0 1 %F,%F Z',
                     $x + $rx, $y, $x + $width - $rx, $rx, $ry, $x + $width, $y + $ry, $y + $height - $ry, $rx, $ry,
                     $x + $width - $rx, $y + $height, $x + $rx, $rx, $ry, $x, $y + $height - $ry, $y + $ry, $rx, $ry, $x + $rx, $y);
        return $this->pathData($d);
      case 'circle':
      case 'ellipse':
        $cx = $this->attribute($iElement, 'cx');
        $cy = $this->attribute($iElement, 'cy');
        $rx = $iElement->localName == 'circle' ? $this->attribute($iElement, 'r') : $this->attribute($iElement, 'rx');
        $ry = $iElement->localName == 'circle' ? $rx : $this->attribute($iElement, 'ry');
        return $rx > 0 && $ry > 0 ? mapExportEllipsePath($cx, $cy, $rx, $ry) : '';
      case 'line':
        return sprintf("%s %s m %s %s l\n", $n($this->attribute($iElement, 'x1')), $n($this->attribute($iElement, 'y1')),
                       $n($this->attribute($iElement, 'x2')), $n($this->attribute($iElement, 'y2')));
      case 'polyline':
      case 'polygon':
        $points = $this->numbers($iElement->getAttribute('points'));
        if (count($points) < 4)
        {
          return '';
        }
        $path = sprintf("%s %s m\n", $n($points[0]), $n($points[1]));
        for ($i = 2; $i + 1 < count($points); $i += 2)
        {
          $path .= sprintf("%s %s l\n", $n($points[$i]), $n($points[$i + 1]));
        }
        return $path . ($iElement->localName == 'polygon' ? "h\n" : '');
      case 'path':
        return $this->pathData($iElement->getAttribute('d'));
    }
    return '';
  }

  private function paint($iPath, $iStyle, $iOpen)
  {
    $fill = $iOpen ? null : $iStyle['fill'];
    $stroke = $iStyle['stroke'];
    if (is_null($fill) && (is_null($stroke) || $iStyle['stroke-width'] <= 0))
    {
      return;
    }
    $operators = '';
    $fillOpacity = is_null($fill) ? 1 : $iStyle['fill-opacity'];
    $strokeOpacity = is_null($stroke) ? 1 : $iStyle['stroke-opacity'];
    if ($fillOpacity < 1 || $strokeOpacity < 1 || $iStyle['mix-blend-mode'] != 'normal')
    {
      $operators .= '/' . $this->page->extGState($fillOpacity, $strokeOpacity, $iStyle['mix-blend-mode']) . " gs\n";
    }
    if (!is_null($fill))
    {
      $operators .= mapExportColorOperator($fill, false);
    }
    if (!is_null($stroke))
    {
      $operators .= mapExportColorOperator($stroke, true);
      $operators .= mapExportNumber($iStyle['stroke-width']) . " w\n";
      $caps = array('butt' => 0, 'round' => 1, 'square' => 2);
      $joins = array('miter' => 0, 'round' => 1, 'bevel' => 2);
      $operators .= (isset($caps[$iStyle['stroke-linecap']]) ? $caps[$iStyle['stroke-linecap']] : 0) . " J\n";
      $operators .= (isset($joins[$iStyle['stroke-linejoin']]) ? $joins[$iStyle['stroke-linejoin']] : 0) . " j\n";
      $operators .= mapExportNumber(max(1, $iStyle['stroke-miterlimit'])) . " M\n";
      if (!is_null($iStyle['stroke-dasharray']) && count($iStyle['stroke-dasharray']) > 0 && array_sum($iStyle['stroke-dasharray']) > 0)
      {
        $operators .= '[' . implode(' ', array_map('mapExportNumber', $iStyle['stroke-dasharray'])) . "] 0 d\n";
      }
    }
    $evenOdd = $iStyle['fill-rule'] == 'evenodd';
    $paintOperator = is_null($fill) ? 'S' : (is_null($stroke) ? ($evenOdd ? 'f*' : 'f') : ($evenOdd ? 'B*' : 'B'));
    $this->page->add($operators . $iPath . $paintOperator . "\n");
  }

  private function textContent($iElement)
  {
    $text = '';
    foreach ($iElement->childNodes as $child)
    {
      if ($child->nodeType == XML_TEXT_NODE || $child->nodeType == XML_CDATA_SECTION_NODE)
      {
        $text .= $child->nodeValue;
      }
    }
    return trim(preg_replace('/\s+/u', ' ', $text));
  }

  private function text($iElement, $iStyle)
  {
    // The text of the element, then each tspan (with its own x/y when it has them)
    $x = $this->attribute($iElement, 'x');
    $y = $this->attribute($iElement, 'y');
    $parts = array(array($iStyle, $x, $y, $this->textContent($iElement), false));
    foreach ($iElement->childNodes as $child)
    {
      if ($child->nodeType == XML_ELEMENT_NODE && $child->localName == 'tspan')
      {
        $style = $this->style($child, $iStyle);
        $parts[] = array($style, $this->attribute($child, 'x', $x), $this->attribute($child, 'y', $y), $this->textContent($child),
                         $child->hasAttribute('x') || $child->hasAttribute('y'));
      }
    }
    $cursorX = $x;
    $cursorY = $y;
    foreach ($parts as $part)
    {
      list($style, $partX, $partY, $text, $positioned) = $part;
      if ($positioned)
      {
        $cursorX = $partX;
        $cursorY = $partY;
      }
      if ($text === '' || is_null($style['fill']))
      {
        continue;
      }
      $bold = $style['font-weight'] == 'bold';
      $size = $style['font-size'];
      $width = mapExportTextWidth($text, $size, $bold);
      $startX = $cursorX - ($style['text-anchor'] == 'middle' ? $width / 2 : ($style['text-anchor'] == 'end' ? $width : 0));
      $baseY = $cursorY + ($style['dominant-baseline'] == 'middle' || $style['dominant-baseline'] == 'central' ? $size * 0.35 : 0);
      $operators = '';
      if ($style['fill-opacity'] < 1 || $style['mix-blend-mode'] != 'normal')
      {
        $operators .= '/' . $this->page->extGState($style['fill-opacity'], 1, $style['mix-blend-mode']) . " gs\n";
      }
      $operators .= mapExportColorOperator($style['fill'], false);
      $operators .= sprintf("BT /%s %s Tf 1 0 0 -1 %s %s Tm %s Tj ET\n", $this->page->font($bold, $style['font-style'] == 'italic'), mapExportNumber($size),
                            mapExportNumber($startX), mapExportNumber($baseY), mapExportPdfString(mapExportToWinAnsi($text)));
      $this->page->add($operators);
      $cursorX = $startX + $width;
    }
  }

  private function image($iElement, $iStyle)
  {
    $href = $iElement->hasAttribute('href') ? $iElement->getAttribute('href') : $iElement->getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    $x = $this->attribute($iElement, 'x');
    $y = $this->attribute($iElement, 'y');
    $width = $this->attribute($iElement, 'width');
    $height = $this->attribute($iElement, 'height');
    if ($width <= 0 || $height <= 0 || !preg_match('/^data:image\/(png|jpe?g);base64,(.*)$/s', trim($href), $match))
    {
      return;
    }
    $data = base64_decode(preg_replace('/\s+/', '', $match[2]));
    if ($data === false)
    {
      return;
    }
    $name = $match[1] == 'png' ? $this->page->addPngData($data) : $this->page->addJpegData($data);
    $size = @getimagesizefromstring($data);
    if (is_null($name) || $size === false)
    {
      return;
    }
    // preserveAspectRatio: none or xMidYMid meet (the default)
    $aspect = $iElement->hasAttribute('preserveAspectRatio') ? trim($iElement->getAttribute('preserveAspectRatio')) : 'xMidYMid meet';
    if ($aspect != 'none' && $size[0] > 0 && $size[1] > 0)
    {
      $scale = min($width / $size[0], $height / $size[1]);
      $x += ($width - $size[0] * $scale) / 2;
      $y += ($height - $size[1] * $scale) / 2;
      $width = $size[0] * $scale;
      $height = $size[1] * $scale;
    }
    if ($iStyle['fill-opacity'] < 1 || $iStyle['mix-blend-mode'] != 'normal')
    {
      $this->page->add('/' . $this->page->extGState($iStyle['fill-opacity'], 1, $iStyle['mix-blend-mode']) . " gs\n");
    }
    $this->page->drawImage($name, $x, $y, $width, $height);
  }

  // The path data (d) as PDF path operators, arcs and quadratic curves become cubic curves
  private function pathData($iData)
  {
    $n = 'mapExportNumber';
    preg_match_all('/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/', $iData, $matches);
    $tokens = $matches[0];
    $count = count($tokens);
    $i = 0;
    $path = '';
    $x = 0;
    $y = 0;
    $startX = 0;
    $startY = 0;
    $lastControlX = null;
    $lastControlY = null;
    $lastCommand = '';
    $command = '';
    $isNumber = function ($iIndex) use (&$tokens, &$count) {
      return $iIndex < $count && !ctype_alpha($tokens[$iIndex]);
    };
    // The flags of an arc can be written together ("a1 1 0 01 1 1"), split them
    $flag = function () use (&$tokens, &$count, &$i) {
      $token = $tokens[$i];
      if (strlen($token) > 1 && ($token[0] == '0' || $token[0] == '1') && $token[1] != '.')
      {
        array_splice($tokens, $i, 1, array($token[0], substr($token, 1)));
        $count = count($tokens);
      }
      return intval($tokens[$i++]) != 0;
    };
    while ($i < $count)
    {
      if (ctype_alpha($tokens[$i]))
      {
        $command = $tokens[$i++];
      }
      elseif ($command == '')
      {
        $i++;
        continue;
      }
      $relative = ctype_lower($command);
      switch (strtoupper($command))
      {
        case 'M':
          if (!$isNumber($i + 1))
          {
            $i = $count;
            break;
          }
          $x = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $y = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $startX = $x;
          $startY = $y;
          $path .= $n($x) . ' ' . $n($y) . " m\n";
          // More pairs are lines
          $command = $relative ? 'l' : 'L';
          $lastControlX = null;
          break;
        case 'L':
          if (!$isNumber($i + 1))
          {
            $i = $count;
            break;
          }
          $x = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $y = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $path .= $n($x) . ' ' . $n($y) . " l\n";
          $lastControlX = null;
          break;
        case 'H':
          if (!$isNumber($i))
          {
            $i = $count;
            break;
          }
          $x = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $path .= $n($x) . ' ' . $n($y) . " l\n";
          $lastControlX = null;
          break;
        case 'V':
          if (!$isNumber($i))
          {
            $i = $count;
            break;
          }
          $y = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $path .= $n($x) . ' ' . $n($y) . " l\n";
          $lastControlX = null;
          break;
        case 'C':
          if (!$isNumber($i + 5))
          {
            $i = $count;
            break;
          }
          $x1 = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $y1 = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $x2 = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $y2 = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $x = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $y = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $path .= implode(' ', array_map($n, array($x1, $y1, $x2, $y2, $x, $y))) . " c\n";
          $lastControlX = $x2;
          $lastControlY = $y2;
          $lastCommand = 'C';
          break;
        case 'S':
          if (!$isNumber($i + 3))
          {
            $i = $count;
            break;
          }
          $x1 = $lastCommand == 'C' && !is_null($lastControlX) ? 2 * $x - $lastControlX : $x;
          $y1 = $lastCommand == 'C' && !is_null($lastControlX) ? 2 * $y - $lastControlY : $y;
          $x2 = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $y2 = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $x = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $y = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $path .= implode(' ', array_map($n, array($x1, $y1, $x2, $y2, $x, $y))) . " c\n";
          $lastControlX = $x2;
          $lastControlY = $y2;
          $lastCommand = 'C';
          break;
        case 'Q':
        case 'T':
          $smooth = strtoupper($command) == 'T';
          if (!$isNumber($i + ($smooth ? 1 : 3)))
          {
            $i = $count;
            break;
          }
          if ($smooth)
          {
            $qx = $lastCommand == 'Q' && !is_null($lastControlX) ? 2 * $x - $lastControlX : $x;
            $qy = $lastCommand == 'Q' && !is_null($lastControlX) ? 2 * $y - $lastControlY : $y;
          }
          else
          {
            $qx = ($relative ? $x : 0) + floatval($tokens[$i++]);
            $qy = ($relative ? $y : 0) + floatval($tokens[$i++]);
          }
          $endX = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $endY = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $path .= implode(' ', array_map($n, array($x + 2 / 3 * ($qx - $x), $y + 2 / 3 * ($qy - $y),
                                                    $endX + 2 / 3 * ($qx - $endX), $endY + 2 / 3 * ($qy - $endY), $endX, $endY))) . " c\n";
          $x = $endX;
          $y = $endY;
          $lastControlX = $qx;
          $lastControlY = $qy;
          $lastCommand = 'Q';
          break;
        case 'A':
          if (!$isNumber($i + 2))
          {
            $i = $count;
            break;
          }
          $rx = abs(floatval($tokens[$i++]));
          $ry = abs(floatval($tokens[$i++]));
          $rotation = floatval($tokens[$i++]);
          if (!$isNumber($i))
          {
            $i = $count;
            break;
          }
          $largeArc = $flag();
          if (!$isNumber($i))
          {
            $i = $count;
            break;
          }
          $sweep = $flag();
          if (!$isNumber($i + 1))
          {
            $i = $count;
            break;
          }
          $endX = ($relative ? $x : 0) + floatval($tokens[$i++]);
          $endY = ($relative ? $y : 0) + floatval($tokens[$i++]);
          $path .= mapExportArcPath($x, $y, $rx, $ry, $rotation, $largeArc, $sweep, $endX, $endY);
          $x = $endX;
          $y = $endY;
          $lastControlX = null;
          break;
        case 'Z':
          $path .= "h\n";
          $x = $startX;
          $y = $startY;
          $lastControlX = null;
          $command = '';
          break;
        default:
          $i++;
      }
      if (strtoupper($command) != 'C' && strtoupper($command) != 'S' && strtoupper($command) != 'Q' && strtoupper($command) != 'T')
      {
        $lastCommand = '';
      }
    }
    return $path;
  }
}

function mapExportColorOperator($iColor, $iStroke)
{
  return sprintf("%s %s %s %s\n", mapExportNumber($iColor[0] / 255), mapExportNumber($iColor[1] / 255), mapExportNumber($iColor[2] / 255),
                 $iStroke ? 'RG' : 'rg');
}

function mapExportEllipsePath($iCx, $iCy, $iRx, $iRy)
{
  $n = 'mapExportNumber';
  $k = 0.5522847498;
  return sprintf("%s %s m\n", $n($iCx + $iRx), $n($iCy)) .
         sprintf("%s %s %s %s %s %s c\n", $n($iCx + $iRx), $n($iCy + $iRy * $k), $n($iCx + $iRx * $k), $n($iCy + $iRy), $n($iCx), $n($iCy + $iRy)) .
         sprintf("%s %s %s %s %s %s c\n", $n($iCx - $iRx * $k), $n($iCy + $iRy), $n($iCx - $iRx), $n($iCy + $iRy * $k), $n($iCx - $iRx), $n($iCy)) .
         sprintf("%s %s %s %s %s %s c\n", $n($iCx - $iRx), $n($iCy - $iRy * $k), $n($iCx - $iRx * $k), $n($iCy - $iRy), $n($iCx), $n($iCy - $iRy)) .
         sprintf("%s %s %s %s %s %s c\nh\n", $n($iCx + $iRx * $k), $n($iCy - $iRy), $n($iCx + $iRx), $n($iCy - $iRy * $k), $n($iCx + $iRx), $n($iCy));
}

// An elliptical arc of SVG as cubic curves (SVG 1.1 implementation notes F.6)
function mapExportArcPath($iX1, $iY1, $iRx, $iRy, $iRotation, $iLargeArc, $iSweep, $iX2, $iY2)
{
  $n = 'mapExportNumber';
  if (($iX1 == $iX2 && $iY1 == $iY2))
  {
    return '';
  }
  if ($iRx == 0 || $iRy == 0)
  {
    return $n($iX2) . ' ' . $n($iY2) . " l\n";
  }
  $phi = deg2rad($iRotation);
  $cos = cos($phi);
  $sin = sin($phi);
  $dx = ($iX1 - $iX2) / 2;
  $dy = ($iY1 - $iY2) / 2;
  $x1p = $cos * $dx + $sin * $dy;
  $y1p = -$sin * $dx + $cos * $dy;
  $rx = $iRx;
  $ry = $iRy;
  $lambda = ($x1p * $x1p) / ($rx * $rx) + ($y1p * $y1p) / ($ry * $ry);
  if ($lambda > 1)
  {
    $rx *= sqrt($lambda);
    $ry *= sqrt($lambda);
  }
  $numerator = $rx * $rx * $ry * $ry - $rx * $rx * $y1p * $y1p - $ry * $ry * $x1p * $x1p;
  $denominator = $rx * $rx * $y1p * $y1p + $ry * $ry * $x1p * $x1p;
  $factor = $denominator == 0 ? 0 : sqrt(max(0, $numerator / $denominator)) * ($iLargeArc == $iSweep ? -1 : 1);
  $cxp = $factor * $rx * $y1p / $ry;
  $cyp = -$factor * $ry * $x1p / $rx;
  $cx = $cos * $cxp - $sin * $cyp + ($iX1 + $iX2) / 2;
  $cy = $sin * $cxp + $cos * $cyp + ($iY1 + $iY2) / 2;
  $angle = function ($iUx, $iUy, $iVx, $iVy) {
    $a = atan2($iUx * $iVy - $iUy * $iVx, $iUx * $iVx + $iUy * $iVy);
    return $a;
  };
  $theta1 = $angle(1, 0, ($x1p - $cxp) / $rx, ($y1p - $cyp) / $ry);
  $delta = $angle(($x1p - $cxp) / $rx, ($y1p - $cyp) / $ry, (-$x1p - $cxp) / $rx, (-$y1p - $cyp) / $ry);
  if (!$iSweep && $delta > 0)
  {
    $delta -= 2 * M_PI;
  }
  elseif ($iSweep && $delta < 0)
  {
    $delta += 2 * M_PI;
  }
  $segments = max(1, (int) ceil(abs($delta) / (M_PI / 2)));
  $step = $delta / $segments;
  $t = 4 / 3 * tan($step / 4);
  $path = '';
  $point = function ($iTheta) use ($cx, $cy, $rx, $ry, $cos, $sin) {
    $x = $rx * cos($iTheta);
    $y = $ry * sin($iTheta);
    return array($cos * $x - $sin * $y + $cx, $sin * $x + $cos * $y + $cy);
  };
  $derivative = function ($iTheta) use ($rx, $ry, $cos, $sin) {
    $x = -$rx * sin($iTheta);
    $y = $ry * cos($iTheta);
    return array($cos * $x - $sin * $y, $sin * $x + $cos * $y);
  };
  for ($s = 0; $s < $segments; $s++)
  {
    $a1 = $theta1 + $s * $step;
    $a2 = $a1 + $step;
    $p1 = $point($a1);
    $p2 = $point($a2);
    $d1 = $derivative($a1);
    $d2 = $derivative($a2);
    $path .= implode(' ', array_map($n, array($p1[0] + $t * $d1[0], $p1[1] + $t * $d1[1], $p2[0] - $t * $d2[0], $p2[1] - $t * $d2[1],
                                              $s == $segments - 1 ? $iX2 : $p2[0], $s == $segments - 1 ? $iY2 : $p2[1]))) . " c\n";
  }
  return $path;
}
?>
