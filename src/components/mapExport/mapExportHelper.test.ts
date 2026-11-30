import { describe, expect, it } from 'vitest';
import { IMapPrices } from '../../models/mapExportModel';
import { drawnBox } from './pngCourseUpload';
import {
  findLayout,
  formatMegabytes,
  frameName,
  pageMegabytes,
  dpi,
  effectiveZoom,
  gridPages,
  latOf,
  lngOf,
  mapPrice,
  mercatorX,
  mercatorY,
  parseIofCourseData,
  parseWorldFile,
  sharpnessDpi
} from './mapExportHelper';

const a4Portrait = { mapWidth: 198, mapHeight: 265 };

const prices: IMapPrices = {
  BASE: { A4: { available: true, base: 30, copy: 20 }, A3: { available: true, base: 50, copy: 30 } },
  GOOD: { A4: { available: true, base: 60, copy: 20 }, A3: { available: false, base: 0, copy: 0 } }
};

describe('mercator', () => {
  it('goes back and forth', () => {
    expect(lngOf(mercatorX(15.83))).toBeCloseTo(15.83, 9);
    expect(latOf(mercatorY(56.2))).toBeCloseTo(56.2, 9);
  });
});

describe('gridPages', () => {
  it('makes one page of the map size at the scale', () => {
    const [page] = gridPages(a4Portrait, 10000, 15.83, 56.2, 1, 1, 10);
    const groundWidth = (page.right - page.left) * Math.cos((56.2 * Math.PI) / 180);
    expect(groundWidth).toBeCloseTo(1980, 6);
    expect((mercatorX(15.83) * 2 - page.left - page.right) / 2).toBeCloseTo(0, 6);
  });

  it('overlaps the pages with 10 mm on the paper, row by row', () => {
    const pages = gridPages(a4Portrait, 10000, 15.83, 56.2, 2, 2, 10);
    expect(pages.map(p => [p.col, p.row])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1]
    ]);
    const metersPerMm = 10 / Math.cos((56.2 * Math.PI) / 180);
    expect((pages[0].right - pages[1].left) / metersPerMm).toBeCloseTo(10, 6);
    expect((pages[2].top - pages[0].bottom) / metersPerMm).toBeCloseTo(10, 6);
  });
});

describe('mapPrice', () => {
  it('is pages * (base + (copies - 1) * copy)', () => {
    expect(mapPrice(prices, 'BASE', 'A4', 1, 1)).toBe(30);
    expect(mapPrice(prices, 'BASE', 'A4', 2, 3)).toBe(140);
    expect(mapPrice(prices, 'GOOD', 'A4', 4, 3)).toBe(400);
  });

  it('is undefined when it is not sold', () => {
    expect(mapPrice(prices, 'GOOD', 'A3', 1, 1)).toBeUndefined();
  });
});

describe('zoom', () => {
  it('uses a lower zoom level when it still gives enough dpi', () => {
    expect(dpi(18, 10000, 56.2)).toBeCloseTo(765, -1);
    // The sharpness shown is half, rounded to 25
    expect(sharpnessDpi(18, 10000, 56.2)).toBe(375);
    expect(sharpnessDpi(16, 10000, 56.2)).toBe(100);
    expect(sharpnessDpi(16, 3000, 56.2)).toBe(25);
    expect(effectiveZoom(18, 16, 10000, 56.2)).toBe(18);
    expect(effectiveZoom(18, 16, 15000, 56.2)).toBe(17);
    expect(effectiveZoom(16, 16, 15000, 56.2)).toBe(16);
  });
});

describe('frames', () => {
  const layout = (frame: string | undefined, mapHeight: number) =>
    ({
      frame,
      paper: 'A4',
      orientation: 'PORTRAIT',
      pageWidth: 210,
      pageHeight: 297,
      mapWidth: 200,
      mapHeight
    }) as const;
  it('finds the layout of the frame', () => {
    const layouts = [layout('okorion', 263), layout('karlskrona', 253)];
    expect(findLayout(layouts, 'A4', 'PORTRAIT', 'karlskrona')?.mapHeight).toBe(253);
    expect(findLayout(layouts, 'A4', 'PORTRAIT')?.mapHeight).toBe(263);
    expect(findLayout([layout(undefined, 250)], 'A4', 'PORTRAIT', 'okorion')?.mapHeight).toBe(250);
  });
  it('names the frame in the language', () => {
    const frames = [{ id: 'jwoc', name: { sv: 'JVM', en: 'JWOC' } }];
    expect(frameName(frames, 'jwoc', 'en-GB')).toBe('JWOC');
    expect(frameName(frames, 'jwoc', 'sv')).toBe('JVM');
    expect(frameName(frames, 'jwoc', 'de')).toBe('JVM');
    expect(frameName(frames, 'other', 'sv')).toBe('other');
  });
});

describe('pageMegabytes', () => {
  // A4 portrait of the OK Orion frame, measured: 3.4 MB in zoom level 16 and 32 MB in 18 at 1:10 000
  const a4 = {
    paper: 'A4',
    orientation: 'PORTRAIT',
    pageWidth: 210,
    pageHeight: 297,
    mapWidth: 195.16,
    mapHeight: 263.62
  } as const;
  it('is about the size of a real PDF page', () => {
    expect(pageMegabytes(a4, 16, 10000, 56.14)).toBeGreaterThan(2.5);
    expect(pageMegabytes(a4, 16, 10000, 56.14)).toBeLessThan(4.5);
    expect(pageMegabytes(a4, 18, 10000, 56.14)).toBeGreaterThan(28);
    expect(pageMegabytes(a4, 18, 10000, 56.14)).toBeLessThan(40);
  });
  it('formats with one decimal under 10 MB', () => {
    expect(formatMegabytes(3.44, 'sv')).toBe('3,4');
    expect(formatMegabytes(31.6, 'sv')).toBe('32');
    expect(formatMegabytes(3.44, 'sv-SE')).toBe('3,4');
    expect(formatMegabytes(3.44, 'en')).toBe('3.4');
  });
});

describe('parseIofCourseData', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<CourseData xmlns="http://www.orienteering.org/datastandard/3.0" iofVersion="3.0">
  <Event><Name>Träning</Name></Event>
  <RaceCourseData>
    <Map><Scale>10000</Scale></Map>
    <Control type="Start"><Id>S1</Id><Position lng="15.80" lat="56.20"/><MapPosition x="1" y="2"/></Control>
    <Control><Id>31</Id><Position lng="15.81" lat="56.21"/></Control>
    <Control><Id>32</Id><Position lng="15.82" lat="56.20"/></Control>
    <Control type="Finish"><Id>F1</Id><Position lng="15.80" lat="56.201"/></Control>
    <Course>
      <Name>Bana 1</Name><Length>3200</Length><Climb>40</Climb>
      <CourseControl type="Start"><Control>S1</Control></CourseControl>
      <CourseControl type="Control"><Control>31</Control></CourseControl>
      <CourseControl type="Control"><Control>32</Control></CourseControl>
      <CourseControl type="Control"><Control>31</Control></CourseControl>
      <CourseControl type="Finish"><Control>F1</Control></CourseControl>
    </Course>
    <Course>
      <Name>Bana 2</Name>
      <CourseControl type="Start"><Control>S1</Control></CourseControl>
      <CourseControl type="Control"><Control>99</Control></CourseControl>
      <CourseControl type="Finish"><Control>F1</Control></CourseControl>
    </Course>
  </RaceCourseData>
</CourseData>`;

  it('reads the scale, the courses and the controls with their positions', () => {
    const data = parseIofCourseData(xml);
    expect(data.scale).toBe(10000);
    expect(data.courses).toHaveLength(2);
    expect(data.courses[0]).toMatchObject({ name: 'Bana 1', length: 3200, climb: 40, missingPositions: 0 });
    expect(data.courses[0].controls.map(c => `${c.type}:${c.code}`)).toEqual([
      'START:S1',
      'CONTROL:31',
      'CONTROL:32',
      'CONTROL:31',
      'FINISH:F1'
    ]);
    expect(data.courses[0].controls[1]).toMatchObject({ lng: 15.81, lat: 56.21 });
  });

  it('counts the controls without a position', () => {
    expect(parseIofCourseData(xml).courses[1].missingPositions).toBe(1);
  });

  it('refuses other files', () => {
    expect(() => parseIofCourseData('<ResultList/>')).toThrow();
    expect(() => parseIofCourseData('not xml')).toThrow();
  });
});

describe('parseWorldFile', () => {
  it('gives the upper left corner from the center of the upper left pixel', () => {
    const world = parseWorldFile('0.5\n0\n0\n-0.5\n1758788.3\n7584932.2\n');
    expect(world.pixelSize).toBe(0.5);
    expect(world.left).toBeCloseTo(1758788.05, 6);
    expect(world.top).toBeCloseTo(7584932.45, 6);
  });

  it('refuses rotated, not square or not Google Mercator', () => {
    expect(() => parseWorldFile('0.5 0.1 0 -0.5 1758788 7584932')).toThrow();
    expect(() => parseWorldFile('0.5 0 0 -0.4 1758788 7584932')).toThrow();
    expect(() => parseWorldFile('0.00001 0 0 -0.00001 15.8 56.2')).not.toThrow();
    expect(() => parseWorldFile('0.5 0 0 -0.5 99999999 7584932')).toThrow();
  });
});

describe('drawnBox', () => {
  it('is the box of the pixels that are not transparent', () => {
    const width = 4;
    const height = 3;
    const pixels = new Uint8ClampedArray(width * height * 4);
    // Alpha at (1, 1) and (2, 2), a nearly transparent pixel at (3, 0) is not counted
    pixels[(1 * width + 1) * 4 + 3] = 255;
    pixels[(2 * width + 2) * 4 + 3] = 100;
    pixels[(0 * width + 3) * 4 + 3] = 5;
    expect(drawnBox(pixels, width, height)).toEqual({ x0: 1, y0: 1, x1: 3, y1: 3 });
    expect(drawnBox(new Uint8ClampedArray(width * height * 4), width, height)).toBeUndefined();
  });
});
