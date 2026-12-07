import { describe, expect, it } from 'vitest';
import {
  adShownInFrame,
  defaultAdWidth,
  descriptionAnchor,
  descriptionColumns,
  descriptionColumnsSvg,
  descriptionInFrame,
  descriptionOutlineMm,
  descriptionRectsMm,
  descriptionSizeMm
} from './courseLayout';

describe('control description in columns', () => {
  it('is one white rectangle in one column', () => {
    expect(descriptionColumns(14)).toEqual({ per: 14, count: 1 });
    expect(descriptionRectsMm(14, 6)).toEqual([[0, 0, 8 * 6 + 4, 14 * 6 + 4]]);
  });

  it('leaves the map under a shorter last column', () => {
    // 14 rows, 9 in the first column and 5 in the second
    const { width, height } = descriptionSizeMm(14, 6, 9);
    expect({ width, height }).toEqual({ width: 2 * 8 * 6 + 4, height: 9 * 6 + 4 });
    expect(descriptionRectsMm(14, 6, 9)).toEqual([
      [0, 0, 8 * 6 + 4, height],
      [8 * 6 + 4, 0, width, 5 * 6 + 4]
    ]);
    expect(descriptionOutlineMm(14, 6, 9)).toEqual([
      [0, 0],
      [width, 0],
      [width, 34],
      [52, 34],
      [52, height],
      [0, height],
      [0, 0]
    ]);
  });

  it('is one rectangle when the columns are full', () => {
    expect(descriptionRectsMm(14, 6, 7)).toHaveLength(1);
  });

  it('has at most 4 columns', () => {
    expect(descriptionColumns(20, 2)).toEqual({ per: 5, count: 4 });
  });
});

describe('the anchor of the control description', () => {
  const paper = { mapX: 5, mapY: 5, mapWidth: 287, mapHeight: 200, pageWidth: 297, pageHeight: 210 };

  it('is the corner closest to a corner of the paper', () => {
    expect(descriptionAnchor(0, 0, 100, 58, paper)).toBe('tl');
    expect(descriptionAnchor(187, 0, 100, 58, paper)).toBe('tr');
    expect(descriptionAnchor(0, 142, 100, 58, paper)).toBe('bl');
    expect(descriptionAnchor(187, 142, 100, 58, paper)).toBe('br');
  });

  it('has the map in the opposite corner', () => {
    // 14 rows, 9 and 5: the notch is one column wide and 4 rows high
    expect(descriptionRectsMm(14, 6, 9, 'br')).toEqual([
      [48, 0, 100, 58],
      [0, 24, 48, 58]
    ]);
    expect(descriptionOutlineMm(14, 6, 9, 'br')).toEqual([
      [0, 24],
      [48, 24],
      [48, 0],
      [100, 0],
      [100, 58],
      [0, 58],
      [0, 24]
    ]);
    expect(descriptionRectsMm(14, 6, 9, 'tr')).toEqual([
      [48, 0, 100, 58],
      [0, 0, 48, 34]
    ]);
    expect(descriptionRectsMm(14, 6, 9, 'bl')).toEqual([
      [0, 0, 52, 58],
      [52, 24, 100, 58]
    ]);
  });

  it('puts the first column at its side and the columns even at its edge', () => {
    const svg = descriptionColumnsSvg({ svg: '<g/>', rows: 14 }, 6, 9, 'c', 'br');
    // Column 1 (rows 0-8) to the right, column 2 (rows 9-13) to the left and 4 rows down
    expect(svg).toContain('<g transform="translate(8 0)"><g clip-path="url(#c0)">');
    expect(svg).toContain('<g transform="translate(0 -5)"><g clip-path="url(#c1)">');
  });

  it('stays when the description is made smaller in a smaller map', () => {
    // 100 x 58 mm in the lower right corner of a map 80 mm wide: 4.75 mm rows, as wide as the map
    const narrow = { mapX: 5, mapY: 5, mapWidth: 80, mapHeight: 100, pageWidth: 90, pageHeight: 110 };
    const place = descriptionInFrame({ x: -20, y: 42, rowMm: 6, rowsPerColumn: 9 }, 14, narrow);
    expect(place.rowMm).toBeCloseTo(4.75);
    expect(place.anchor).toBe('br');
    expect(place.x + place.width).toBeCloseTo(80);
    expect(place.y + place.height).toBeCloseTo(100);
  });
});

describe('the width of a dropped advertisement', () => {
  // 1: square, 2: twice as wide as high, 3: removed from the library
  const aspectOf = (adId: number) => ({ 1: 1, 2: 0.5 })[adId];
  const map = { mapWidth: 200, mapHeight: 280 };

  it('is a quarter of the map when there are no advertisements', () => {
    expect(defaultAdWidth(1, aspectOf, [[], [], []], map)).toBe(50);
  });

  it('is as the same picture, nearest first', () => {
    expect(defaultAdWidth(1, aspectOf, [[], [{ adId: 1, width: 30 }], [{ adId: 1, width: 70 }]], map)).toBe(30);
    expect(defaultAdWidth(1, aspectOf, [[{ adId: 2, width: 90 }], [], [{ adId: 1, width: 70 }]], map)).toBe(70);
  });

  it('covers as much as the average of the others, on the page before the course and the package', () => {
    // 40x40 and 60x30 (1600 and 1800 mm²): 1700 mm² as a square
    const page = [
      { adId: 1, width: 40 },
      { adId: 2, width: 60 }
    ];
    expect(defaultAdWidth(4, id => (id === 4 ? 1 : aspectOf(id)), [page, [{ adId: 1, width: 100 }], []], map)).toBe(
      41.2
    );
    // Another picture twice as wide: 2 * 1700 = w², 58.3 wide and 29.2 high
    expect(defaultAdWidth(5, id => (id === 5 ? 0.5 : aspectOf(id)), [[], page, []], map)).toBe(58.3);
    // Pictures not in the library don't count
    expect(defaultAdWidth(1, aspectOf, [[{ adId: 3, width: 10 }], [], []], map)).toBe(50);
  });

  it('fits in the map with the white edge', () => {
    expect(defaultAdWidth(1, aspectOf, [[{ adId: 1, width: 500 }], [], []], map)).toBe(190);
  });
});

describe('adShownInFrame', () => {
  it('shows an advertisement of all frames everywhere but where it was removed', () => {
    const ad = { hiddenFrames: ['okorion'] };
    expect(adShownInFrame(ad)).toBe(true);
    expect(adShownInFrame(ad, 'default')).toBe(true);
    expect(adShownInFrame(ad, 'okorion')).toBe(false);
  });

  it('shows an advertisement of one frame only in that frame', () => {
    const ad = { onlyFrame: 'okorion' };
    expect(adShownInFrame(ad)).toBe(false);
    expect(adShownInFrame(ad, 'default')).toBe(false);
    expect(adShownInFrame(ad, 'okorion')).toBe(true);
  });
});
