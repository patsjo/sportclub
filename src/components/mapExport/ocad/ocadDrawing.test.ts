import { describe, expect, it } from 'vitest';
import { arcsWithoutGaps, circleGaps, Drawing, overprintRole } from './ocadDrawing';
import { IOcdColor, IOcdFile, IOcdObject } from './ocdFile';

describe('circle gaps', () => {
  it('reads the gaps of a cut control circle from the points after the first (tenths of a degree with the flags)', () => {
    // The control 209 of JWOC 2026 Long: -19.2° to 1.3°, 47° to 69.7°, 182.6° to 216.9°
    const o = {
      coords: [
        { x: 7993, y: 26496, fx: 0, fy: 0 },
        { x: -1, y: 0, fx: 64, fy: 13 },
        { x: 1, y: 2, fx: 214, fy: 185 },
        { x: 7, y: 8, fx: 34, fy: 121 }
      ]
    } as unknown as IOcdObject;
    expect(circleGaps(o)).toEqual([
      [-19.2, 1.3],
      [47, 69.7],
      [182.6, 216.9]
    ]);
  });

  it('gives the arcs without the gaps, one arc over 0°', () => {
    expect(
      arcsWithoutGaps([
        [-19.2, 1.3],
        [47, 69.7],
        [182.6, 216.9]
      ]).map(a => a.map(v => Math.round(v * 10) / 10))
    ).toEqual([
      [1.3, 47],
      [69.7, 182.6],
      [216.9, 340.8]
    ]);
    expect(arcsWithoutGaps([[10, 20]])).toEqual([[-340, 10]]);
    expect(arcsWithoutGaps([[0, 360]])).toEqual([]);
  });
});

const color = (number: number, name: string, cmyk: IOcdColor['cmyk'], order: number): IOcdColor => ({
  number,
  name,
  cmyk,
  opacity: 1,
  order
});
const upper = color(50, 'Övre violett för banpåtryck', [35, 85, 0, 0], 0);
const white = color(51, 'Vit för banpåtryck', [0, 0, 0, 0], 1);
const lower = color(52, 'Undre violett för banpåtryck', [35, 85, 0, 0], 2);
const file = { colors: new Map([upper, white, lower].map(c => [c.number, c])) } as unknown as IOcdFile;

describe('overprintRole', () => {
  it('tells the white, the upper and the lower purple (and every other colour) apart', () => {
    expect(overprintRole(upper)).toBe('upper');
    expect(overprintRole(color(3, 'Upper purple for course planning', [35, 85, 0, 0], 0))).toBe('upper');
    expect(overprintRole(white)).toBe('white');
    expect(overprintRole(lower)).toBe('lower');
    expect(overprintRole(color(36, 'Violett', [40, 100, 0, 0], 0))).toBe('lower');
  });
});

describe('Drawing', () => {
  it('groups the colours with their roles, covering, and the numbers last', () => {
    const drawing = new Drawing(
      file,
      (x, y) => [x, y],
      1,
      () => undefined
    );
    drawing.circle(52, 0, 0, 10, 1);
    drawing.number = true;
    drawing.text(52, 20, 20, 5, 'start', false, '1');
    drawing.number = false;
    drawing.circle(51, 0, 0, 12);
    drawing.circle(50, 0, 0, 2);
    const svg = drawing.svg();
    expect(svg).toBe(
      '<g data-o="lower"><circle cx="0" cy="0" r="10" fill="none" stroke="#a626ff" stroke-width="1"/></g>' +
        '<g data-o="white"><circle cx="0" cy="0" r="12" fill="#ffffff"/></g>' +
        '<g data-o="upper"><circle cx="0" cy="0" r="2" fill="#a626ff"/></g>' +
        '<g data-o="number"><text x="20" y="20" font-family="Arial, Helvetica, sans-serif" font-size="5" fill="#a626ff">1</text></g>'
    );
  });
});
