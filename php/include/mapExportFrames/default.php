<?php
//############################################################
//# File:    default.php                                     #
//# Created: 2026-11-29                                      #
//# Author:  Patrik Sjokvist                                 #
//# -------------------------------------------------------- #
//# The default frame of an exported map, for any club: the  #
//# logo (cMAP_EXPORT_LOGO_FILE), the title, the scale with  #
//# a scale bar, the page and what is paid for, in a strip   #
//# under the map. See mapExportFrame.php for how to make    #
//# the frame of your own club.                              #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-29  PatSjo  Initial version                      #
//############################################################

class MapExportFrame_default
{
  // The page and the map on it, in mm from the upper left corner
  public function layout($iPaper, $iOrientation)
  {
    list($width, $height) = mapExportPaperSize($iPaper, $iOrientation);
    // Most printers print everything 5 mm from the edge (HP/Brother laser about 4.2 mm, inkjet 3-5 mm)
    $margin = 5;
    $info = $iPaper == 'A3' ? 22 : 18;
    $gap = 2;
    return array(
      'paper' => $iPaper,
      'orientation' => $iOrientation,
      'pageWidth' => $width,
      'pageHeight' => $height,
      'mapX' => $margin,
      'mapY' => $margin,
      'mapWidth' => $width - 2 * $margin,
      'mapHeight' => $height - 2 * $margin - $info - $gap,
      'infoX' => $margin,
      'infoY' => $height - $margin - $info,
      'infoWidth' => $width - 2 * $margin,
      'infoHeight' => $info
    );
  }

  // The frame (SVG elements, no <svg>) over the map.
  // $iInfo: title, subtitle, scale, pageIndex (0-), pageCount, cols, rows and gridIndex (the grid of the part of the
  // course, see mapExportItemPages), license (lines), logo (array: dataUrl, width, height, or null)
  public function svg($iLayout, $iInfo)
  {
    $blue = '#5882E4';
    $w = $iLayout['pageWidth'];
    $h = $iLayout['pageHeight'];
    $mx = $iLayout['mapX'];
    $my = $iLayout['mapY'];
    $mw = $iLayout['mapWidth'];
    $mh = $iLayout['mapHeight'];
    $ix = $iLayout['infoX'];
    $iy = $iLayout['infoY'];
    $iw = $iLayout['infoWidth'];
    $ih = $iLayout['infoHeight'];
    $a3 = $iLayout['paper'] == 'A3';
    $f = $a3 ? 1.2 : 1;

    // White around the map (the map is drawn under the frame, it can go outside its rectangle)
    $svg = sprintf('<path fill="#ffffff" fill-rule="evenodd" d="M0,0 H%1$s V%2$s H0 Z M%3$s,%4$s V%6$s H%5$s V%4$s Z"/>',
                   mapExportSvgNumber($w), mapExportSvgNumber($h), mapExportSvgNumber($mx), mapExportSvgNumber($my),
                   mapExportSvgNumber($mx + $mw), mapExportSvgNumber($my + $mh));
    $svg .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="none" stroke="#000000" stroke-width="0.3"/>',
                    mapExportSvgNumber($mx), mapExportSvgNumber($my), mapExportSvgNumber($mw), mapExportSvgNumber($mh));
    // A blue line over the information
    $svg .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/>', mapExportSvgNumber($ix), mapExportSvgNumber($iy),
                    mapExportSvgNumber($iw), mapExportSvgNumber(0.8 * $f), $blue);

    $top = $iy + 0.8 * $f + 1.5 * $f;
    $bottom = $iy + $ih;
    $x = $ix;

    // The logo
    if (!is_null($iInfo['logo']))
    {
      $logoHeight = $bottom - $top;
      $logoWidth = $logoHeight * $iInfo['logo']['width'] / max(1, $iInfo['logo']['height']);
      $svg .= sprintf('<image x="%s" y="%s" width="%s" height="%s" href="%s"/>', mapExportSvgNumber($x), mapExportSvgNumber($top),
                      mapExportSvgNumber($logoWidth), mapExportSvgNumber($logoHeight), $iInfo['logo']['dataUrl']);
      $x += $logoWidth + 3 * $f;
    }

    // From the right: what is paid for, the page, the scale. The title gets what is left.
    $licenseWidth = ($a3 ? 64 : 50);
    $pageWidth = ($a3 ? 22 : 18);
    $scaleWidth = ($a3 ? 60 : 50);
    $right = $ix + $iw;

    $lineHeight = 3.0 * $f;
    $licenseSize = 2.2 * $f;
    $licenseY = $top + $licenseSize;
    foreach ($iInfo['license'] as $index => $line)
    {
      $svg .= mapExportSvgText($right, $licenseY + $index * $lineHeight,
                               mapExportFitText($line, $licenseSize, $index == 0, $licenseWidth), $licenseSize, $index == 0, 'end',
                               $index == 0 ? '#000000' : '#333333');
    }
    $right -= $licenseWidth + 3 * $f;

    // The page, with the pages as small rectangles when there are more than one
    // All pages of the item (a course with map exchanges has a grid for each part)
    $pageCount = isset($iInfo['pageCount']) ? $iInfo['pageCount'] : $iInfo['cols'] * $iInfo['rows'];
    $pageCenter = $right - $pageWidth / 2;
    if ($pageCount > 1)
    {
      $svg .= mapExportSvgText($pageCenter, $top + 2.6 * $f, 'Sida ' . ($iInfo['pageIndex'] + 1) . ' av ' . $pageCount, 2.6 * $f, true, 'middle');
      $cell = min(($pageWidth - 2) / $iInfo['cols'], ($bottom - $top - 4.5 * $f) / $iInfo['rows'], 4 * $f);
      $gridX = $pageCenter - $cell * $iInfo['cols'] / 2;
      $gridY = $top + 4.2 * $f;
      for ($row = 0; $row < $iInfo['rows']; $row++)
      {
        for ($col = 0; $col < $iInfo['cols']; $col++)
        {
          $current = $row * $iInfo['cols'] + $col == (isset($iInfo['gridIndex']) ? $iInfo['gridIndex'] : $iInfo['pageIndex']);
          $svg .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="%s" stroke="#000000" stroke-width="0.15"/>',
                          mapExportSvgNumber($gridX + $col * $cell), mapExportSvgNumber($gridY + $row * $cell), mapExportSvgNumber($cell),
                          mapExportSvgNumber($cell), $current ? $blue : '#ffffff');
        }
      }
    }
    $right -= $pageWidth + 3 * $f;

    // The scale and the scale bar
    $scale = $iInfo['scale'];
    $barMeters = mapExportScaleBarMeters($scale);
    $barMm = $barMeters * 1000 / $scale;
    $barX = $right - $barMm;
    $svg .= mapExportSvgText($right, $top + 3.6 * $f, 'Skala 1:' . mapExportThousands($scale), 3.6 * $f, true, 'end');
    $barY = $top + 6.2 * $f;
    $barHeight = 1.4 * $f;
    for ($i = 0; $i < 4; $i++)
    {
      $svg .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/>', mapExportSvgNumber($barX + $i * $barMm / 4),
                      mapExportSvgNumber($barY), mapExportSvgNumber($barMm / 4), mapExportSvgNumber($barHeight), $i % 2 == 0 ? '#000000' : '#ffffff');
    }
    $svg .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="none" stroke="#000000" stroke-width="0.2"/>',
                    mapExportSvgNumber($barX), mapExportSvgNumber($barY), mapExportSvgNumber($barMm), mapExportSvgNumber($barHeight));
    $labelY = $barY + $barHeight + 2.4 * $f;
    $svg .= mapExportSvgText($barX, $labelY, '0', 2.2 * $f, false, 'middle');
    $svg .= mapExportSvgText($barX + $barMm / 2, $labelY, mapExportThousands($barMeters / 2), 2.2 * $f, false, 'middle');
    $svg .= mapExportSvgText($barX + $barMm, $labelY, mapExportThousands($barMeters) . ' m', 2.2 * $f, false, 'middle');
    $right -= max($barMm, mapExportTextWidth('Skala 1:' . mapExportThousands($scale), 3.6 * $f, true)) + 4 * $f;

    // The title and the subtitle
    $titleWidth = max(10, $right - $x);
    $svg .= mapExportSvgText($x, $top + 5 * $f, mapExportFitText($iInfo['title'], 5 * $f, true, $titleWidth), 5 * $f, true);
    if ($iInfo['subtitle'] != '')
    {
      $svg .= mapExportSvgText($x, $top + 9.2 * $f, mapExportFitText($iInfo['subtitle'], 3 * $f, false, $titleWidth), 3 * $f, false, 'start', '#333333');
    }
    if (isset($iInfo['note']) && $iInfo['note'] != '')
    {
      $svg .= mapExportSvgText($x, $bottom - 0.4 * $f, mapExportFitText($iInfo['note'], 2.2 * $f, false, $titleWidth), 2.2 * $f, false, 'start', '#555555');
    }
    return $svg;
  }
}
?>
