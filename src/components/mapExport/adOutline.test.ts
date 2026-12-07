import { describe, expect, it } from 'vitest';
import { adShapeMm, convexHull, outlineOfPixels, simplifiedHull, validOutline } from './adOutline';

/** A picture of width x height pixels, the ones of seen are of the color */
const pixels = (width: number, height: number, seen: (x: number, y: number) => number[] | undefined) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const color = seen(x, y);
      if (color) data.set(color, (y * width + x) * 4);
    }
  return data;
};
const BLACK = [0, 0, 0, 255];
const WHITE = [255, 255, 255, 255];

describe('convexHull', () => {
  it('is the corners around the points, not the ones inside or on an edge', () => {
    const hull = convexHull([
      [0, 0],
      [2, 0],
      [1, 0],
      [2, 2],
      [0, 2],
      [1, 1]
    ]);
    expect(hull).toHaveLength(4);
    expect(hull).toEqual(
      expect.arrayContaining([
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2]
      ])
    );
  });
});

describe('simplifiedHull', () => {
  it('keeps at most the corners asked for, the ones that matter', () => {
    const circle = Array.from({ length: 100 }, (_, i) => [
      Math.cos((i / 100) * 2 * Math.PI),
      Math.sin((i / 100) * 2 * Math.PI)
    ]);
    expect(simplifiedHull(circle, 12)).toHaveLength(12);
  });
});

describe('outlineOfPixels', () => {
  it('is the hull of the logo, not of the transparent or white around it', () => {
    // A triangle on white, in a transparent picture
    const data = pixels(10, 10, (x, y) => (y >= 2 && y < 8 && x >= 2 && x <= y ? BLACK : y < 9 ? WHITE : undefined));
    const outline = outlineOfPixels(data, 10, 10)!;
    expect(validOutline(outline)).toBe(true);
    const xs = outline.map(p => p[0]);
    const ys = outline.map(p => p[1]);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([0.2, 0.8, 0.2, 0.8]);
    // A triangle, not the square around it
    expect(outline.length).toBeLessThan(6);
    expect(outline).not.toContainEqual([0.8, 0.2]);
  });

  it('is the hull of a white logo on a transparent picture, null when nothing is seen', () => {
    const white = outlineOfPixels(
      pixels(4, 4, (x, y) => (x === 1 && y === 1 ? WHITE : undefined)),
      4,
      4
    );
    expect(white).toEqual(
      expect.arrayContaining([
        [0.25, 0.25],
        [0.5, 0.5]
      ])
    );
    expect(
      outlineOfPixels(
        pixels(4, 4, () => undefined),
        4,
        4
      )
    ).toBeNull();
  });
});

describe('adShapeMm', () => {
  const bounds = (shape: number[][]) => {
    const xs = shape.map(p => p[0]);
    const ys = shape.map(p => p[1]);
    return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  };

  it('is the whole picture with the edge and round corners without an outline', () => {
    const shape = adShapeMm(undefined, 40, 20, 5);
    expect(bounds(shape)).toEqual([-25, 25, -15, 15]);
    // Round outside a corner: 5 mm from it
    const corner = shape.find(([x, y]) => x > 20 && y > 10)!;
    expect(Math.hypot(corner[0] - 20, corner[1] - 10)).toBeCloseTo(5, 1);
  });

  it('follows the outline of the logo, the edge outside it', () => {
    // A triangle in the picture, either way around
    const triangle = [
      [0.5, 0],
      [1, 1],
      [0, 1]
    ];
    for (const outline of [triangle, [...triangle].reverse()]) {
      const shape = adShapeMm(outline, 40, 20, 5);
      // The round corners in steps of at most 15 degrees
      bounds(shape).forEach((value, i) => expect(Math.abs(value - [-25, 25, -15, 15][i])).toBeLessThan(0.1));
      // Nothing of the white near the upper corners of the picture
      expect(shape.some(([x, y]) => x > 15 && y < -5)).toBe(false);
    }
  });
});
