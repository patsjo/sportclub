<?php
//############################################################
//# File:    mapExportFrame.php                              #
//# Created: 2026-11-29                                      #
//# Author:  Patrik Sjokvist                                 #
//# -------------------------------------------------------- #
//# The frame of an exported map page, as SVG in mm. Each    #
//# frame has an id, the name of a file in                   #
//# include/mapExportFrames, e.g. "okorion" is okorion.php   #
//# with the class MapExportFrame_okorion. "default" is a    #
//# frame for any club. The buyer chooses one of the frames  #
//# of the club (mapExport.frames in the club config, with   #
//# the names), cMAP_EXPORT_FRAME (at the top of             #
//# mapExport/mapExport.php) is used when none is chosen and #
//# cMAP_EXPORT_FRAMES can limit which ones the server makes.#
//# A frame has two methods:                                 #
//#  layout($paper, $orientation)  the page and where the    #
//#                        map is on it (see default.php),   #
//#                        optional attributionRight and     #
//#                        attributionBottom: where the      #
//#                        copyright of the map ends (the    #
//#                        lower right corner of the map     #
//#                        when they are missing), optional  #
//#                        overMap: rectangles (left, top,   #
//#                        right, bottom) of what the frame  #
//#                        draws over the map, the control   #
//#                        description of a course is put    #
//#                        beside them                       #
//#  svg($layout, $info)   the frame drawn over the map:     #
//#                        logo, title, scale, scale bar,    #
//#                        the page and what is paid for     #
//# The same SVG is the preview in the browser and is drawn  #
//# in the PDF (see MapExportSvg in mapExportPdf.php).       #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-29  PatSjo  Initial version                      #
//############################################################

// Is there a frame with the id (a file in include/mapExportFrames) that the server may make (cMAP_EXPORT_FRAMES)
function mapExportFrameExists($iFrameId)
{
  if (!is_string($iFrameId) || $iFrameId == '' || preg_match('/[^a-zA-Z0-9_]/', $iFrameId))
  {
    return false;
  }
  $allowed = isset($GLOBALS['cMAP_EXPORT_FRAMES']) ? $GLOBALS['cMAP_EXPORT_FRAMES'] : null;
  if (is_array($allowed) && !in_array($iFrameId, $allowed, true))
  {
    return false;
  }
  return is_file(__DIR__ . '/mapExportFrames/' . $iFrameId . '.php');
}

// The id of the frame: the chosen one when it exists, else the frame of the club (cMAP_EXPORT_FRAME), else "default"
function mapExportFrameId($iFrameId = null)
{
  if (mapExportFrameExists($iFrameId))
  {
    return $iFrameId;
  }
  $clubFrame = isset($GLOBALS['cMAP_EXPORT_FRAME']) ? $GLOBALS['cMAP_EXPORT_FRAME'] : null;
  return is_string($clubFrame) && preg_match('/^[a-zA-Z0-9_]+$/', $clubFrame) && is_file(__DIR__ . '/mapExportFrames/' . $clubFrame . '.php')
    ? $clubFrame : 'default';
}

function mapExportFrame($iFrameId = null)
{
  static $frames = array();
  $id = mapExportFrameId($iFrameId);
  if (!isset($frames[$id]))
  {
    include_once(__DIR__ . '/mapExportFrames/' . $id . '.php');
    $class = 'MapExportFrame_' . $id;
    $frames[$id] = new $class();
  }
  return $frames[$id];
}

// The page and the map on it, the id of the frame is in it (frame)
function mapExportFrameLayout($iPaper, $iOrientation, $iFrameId = null)
{
  $id = mapExportFrameId($iFrameId);
  $layout = mapExportFrame($id)->layout($iPaper, $iOrientation);
  $layout['frame'] = $id;
  return $layout;
}

function mapExportFrameSvg($iLayout, $iInfo)
{
  return mapExportFrame(isset($iLayout['frame']) ? $iLayout['frame'] : null)->svg($iLayout, $iInfo);
}

// The page size in mm, the paper standing (portrait) or lying (landscape)
function mapExportPaperSize($iPaper, $iOrientation)
{
  $size = $iPaper == 'A3' ? array(297, 420) : array(210, 297);
  return $iOrientation == 'LANDSCAPE' ? array($size[1], $size[0]) : $size;
}

function mapExportXml($iText)
{
  return htmlspecialchars($iText, ENT_QUOTES | ENT_XML1, 'UTF-8');
}

function mapExportSvgNumber($iValue)
{
  return mapExportNumber($iValue);
}

// The text cut to the width (mm) with an ellipsis
function mapExportFitText($iText, $iFontSize, $iBold, $iWidth)
{
  if (mapExportTextWidth($iText, $iFontSize, $iBold) <= $iWidth)
  {
    return $iText;
  }
  // The characters, without mbstring
  preg_match_all('/./us', $iText, $matches);
  $characters = $matches[0];
  while (count($characters) > 1 && mapExportTextWidth(implode('', $characters) . '…', $iFontSize, $iBold) > $iWidth)
  {
    array_pop($characters);
  }
  return rtrim(implode('', $characters)) . '…';
}

// The title on one line when it is at most iWidth wide, else on two lines of about the same width (at a space)
function mapExportSplitTitle($iTitle, $iSize, $iWidth, $iBold = true)
{
  if (mapExportTextWidth($iTitle, $iSize, $iBold) <= $iWidth)
  {
    return array($iTitle);
  }
  preg_match_all('/./us', $iTitle, $matches);
  $characters = $matches[0];
  $best = null;
  foreach ($characters as $index => $character)
  {
    if ($character != ' ' || $index == 0)
    {
      continue;
    }
    $first = rtrim(implode('', array_slice($characters, 0, $index)));
    $second = ltrim(implode('', array_slice($characters, $index + 1)));
    if ($first == '' || $second == '')
    {
      continue;
    }
    $widest = max(mapExportTextWidth($first, $iSize, $iBold), mapExportTextWidth($second, $iSize, $iBold));
    if (is_null($best) || $widest < $best[0])
    {
      $best = array($widest, $first, $second);
    }
  }
  return is_null($best) ? array($iTitle) : array($best[1], $best[2]);
}

// The lines smaller (at most iSize, at least iMinSize) so that each is at most iWidth wide, and cut with an ellipsis
// when they still are too wide. Returns the lines and the size.
function mapExportFitLines($iLines, $iSize, $iMinSize, $iBold, $iWidth)
{
  $widest = 0;
  foreach ($iLines as $line)
  {
    $widest = max($widest, mapExportTextWidth($line, $iSize, $iBold));
  }
  // A little less than exactly as wide, which can be a little too wide when it is rounded
  $size = $widest <= $iWidth ? $iSize : max($iMinSize, 0.999 * $iSize * $iWidth / $widest);
  $lines = array();
  foreach ($iLines as $line)
  {
    $lines[] = mapExportFitText($line, $size, $iBold, $iWidth);
  }
  return array($lines, $size);
}

// The text in capital letters (also å, ä, ö)
function mapExportStrToUpper($iText)
{
  return function_exists('mb_strtoupper') ? mb_strtoupper($iText, 'UTF-8') : strtoupper($iText);
}

// The points (x,y) of an SVG path moved to x, y and scaled
function mapExportPlacePath($iPath, $iX, $iY, $iFactor)
{
  return preg_replace_callback('/(-?[\d.]+),(-?[\d.]+)/', function ($iMatch) use ($iX, $iY, $iFactor) {
    return mapExportSvgNumber($iX + floatval($iMatch[1]) * $iFactor) . ',' . mapExportSvgNumber($iY + floatval($iMatch[2]) * $iFactor);
  }, $iPath);
}

function mapExportSvgText($iX, $iY, $iText, $iFontSize, $iBold = false, $iAnchor = 'start', $iColor = '#000000')
{
  return sprintf('<text x="%s" y="%s" font-family="Helvetica, Arial, sans-serif" font-size="%s"%s%s fill="%s">%s</text>',
                 mapExportSvgNumber($iX), mapExportSvgNumber($iY), mapExportSvgNumber($iFontSize), $iBold ? ' font-weight="bold"' : '',
                 $iAnchor == 'start' ? '' : ' text-anchor="' . $iAnchor . '"', $iColor, mapExportXml($iText));
}

// The length of the scale bar in meters, 25-60 mm on the paper
function mapExportScaleBarMeters($iScale)
{
  foreach (array(1000, 500, 250, 200, 100, 50) as $meters)
  {
    if ($meters * 1000 / $iScale <= 60)
    {
      return $meters;
    }
  }
  return 50;
}

// A number with a space between the thousands (1:10 000)
function mapExportThousands($iValue)
{
  return number_format($iValue, 0, ',', ' ');
}

?>
