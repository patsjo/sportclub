import { AD_BORDER_MM } from './ocad/courseLayout';

/*
 * The white under an advertisement follows the outside of the logo: the convex hull of what is seen in the picture (no
 * holes, nothing bent inwards), AD_BORDER_MM outside it with round corners. The hull is found in the browser from the
 * picture when the pages of a course are opened, saved with the advertisements on the pages as corners in parts of its
 * width and height (0-1), and the white is made of it where the advertisement is drawn (here and in
 * mapExportAdShapeMm on the server).
 */

/** The picture is analysed with this many pixels along its longer side */
const OUTLINE_PIXELS = 400;
/** At most this many corners are saved */
export const MAX_OUTLINE_CORNERS = 48;
/** A pixel is seen from this alpha, and it is not white (the paper) below this in its darkest channel */
const SEEN_ALPHA = 24;
const WHITE = 240;
/** The round corners of the white edge, at most this angle per step */
const ARC_STEP = Math.PI / 12;

/** The convex hull (monotone chain), without points on its edges */
export const convexHull = (points: number[][]): number[][] => {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const cross = (o: number[], a: number[], b: number[]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: number[][]) => {
    const hull: number[][] = [];
    list.forEach(p => {
      while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
      hull.push(p);
    });
    hull.pop();
    return hull;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
};

/** Twice the signed area of a polygon */
const doubleArea = (points: number[][]) =>
  points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return sum + x * ny - nx * y;
  }, 0);

/**
 * At most max corners of a convex hull: the corner that adds the least area is removed first. What it cuts off of the
 * logo is a small part of a pixel of the analysed picture, well inside the white edge.
 */
export const simplifiedHull = (hull: number[][], max = MAX_OUTLINE_CORNERS): number[][] => {
  let points = hull;
  while (points.length > max) {
    let least = 0;
    let leastArea = Infinity;
    points.forEach((p, i) => {
      const a = points[(i + points.length - 1) % points.length];
      const b = points[(i + 1) % points.length];
      const area = Math.abs(doubleArea([a, p, b]));
      if (area < leastArea) {
        leastArea = area;
        least = i;
      }
    });
    points = points.filter((_, i) => i !== least);
  }
  return points;
};

/**
 * The outline of the logo from the pixels of the picture (RGBA, width x height): the convex hull of the pixels seen
 * that are not white, of all pixels seen when it is all white (a white logo), null when nothing is seen. Corners in
 * parts of the width and height, the y down.
 */
export const outlineOfPixels = (data: Uint8ClampedArray, width: number, height: number): number[][] | null => {
  const edges = (seen: (i: number) => boolean) => {
    const points: number[][] = [];
    for (let y = 0; y < height; y++) {
      let left = -1;
      let right = -1;
      for (let x = 0; x < width; x++) {
        if (seen((y * width + x) * 4)) {
          if (left < 0) left = x;
          right = x;
        }
      }
      // The outer corners of the pixels at the ends of the row
      if (left >= 0) points.push([left, y], [left, y + 1], [right + 1, y], [right + 1, y + 1]);
    }
    return points;
  };
  let points = edges(i => data[i + 3] >= SEEN_ALPHA && Math.min(data[i], data[i + 1], data[i + 2]) < WHITE);
  if (points.length === 0) points = edges(i => data[i + 3] >= SEEN_ALPHA);
  if (points.length === 0) return null;
  const hull = simplifiedHull(convexHull(points));
  if (hull.length < 3) return null;
  const round = (value: number) => Math.round(value * 10000) / 10000;
  return hull.map(([x, y]) => [round(x / width), round(y / height)]);
};

const loadImage = (src: string, crossOrigin = false) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('image'));
    image.src = src;
  });

/**
 * The outline of the logo in a picture (an SVG, PNG or JPEG blob) of this size (pixels, of an SVG its viewBox, else
 * the size the browser gives it), see outlineOfPixels
 */
export const pictureOutline = async (picture: Blob, size?: { width: number; height: number }) => {
  const url = URL.createObjectURL(picture);
  try {
    const image = await loadImage(url);
    const width = size?.width ?? image.naturalWidth;
    const height = size?.height ?? image.naturalHeight;
    if (!(width > 0 && height > 0)) return null;
    const scale = OUTLINE_PIXELS / Math.max(width, height);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('canvas');
    context.drawImage(image, 0, 0, w, h);
    return outlineOfPixels(context.getImageData(0, 0, w, h).data, w, h);
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** The longest side of a clipped picture (pixels) */
const MAX_CLIPPED_PIXELS = 1200;

/**
 * The picture of an advertisement (an url) clipped to the outside of its logo, as the PDF draws it (the white around
 * the logo in a PNG or JPEG is not drawn over the map), width x height its size (pixels, of an SVG its viewBox)
 */
export const clippedPicture = async (src: string, outline: number[][], width: number, height: number) => {
  const image = await loadImage(src, !src.startsWith('data:') && !src.startsWith('blob:'));
  const scale = Math.min(1, MAX_CLIPPED_PIXELS / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.beginPath();
  outline.forEach(([x, y], i) =>
    i === 0 ? context.moveTo(x * canvas.width, y * canvas.height) : context.lineTo(x * canvas.width, y * canvas.height)
  );
  context.closePath();
  context.clip();
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
};

/** The corners are 3 to MAX_OUTLINE_CORNERS points in the picture (0-1), as the server checks them */
export const validOutline = (outline: unknown): outline is number[][] =>
  Array.isArray(outline) &&
  outline.length >= 3 &&
  outline.length <= MAX_OUTLINE_CORNERS &&
  outline.every(
    point =>
      Array.isArray(point) &&
      point.length === 2 &&
      point.every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1)
  );

/** The whole picture, the white of a picture without an outline */
const WHOLE_PICTURE = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1]
];

/**
 * The white under an advertisement widthMm x heightMm: the outline of its logo (the whole picture without one) with an
 * edge of borderMm, round outside the corners. Mm from its middle, x right and y down, not turned, not closed.
 */
export const adShapeMm = (
  outline: number[][] | null | undefined,
  widthMm: number,
  heightMm: number,
  borderMm = AD_BORDER_MM
): number[][] => {
  const toMm = (corners: number[][]) => corners.map(([x, y]) => [(x - 0.5) * widthMm, (y - 0.5) * heightMm]);
  let points = toMm(validOutline(outline) ? outline : WHOLE_PICTURE);
  if (Math.abs(doubleArea(points)) < 1e-6) points = toMm(WHOLE_PICTURE);
  // Turning one way (with the outward normal of an edge (dy, -dx))
  if (doubleArea(points) < 0) points = [...points].reverse();
  const normal = (a: number[], b: number[]) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return Math.atan2(-(b[0] - a[0]) / length, (b[1] - a[1]) / length);
  };
  const round = (value: number) => Math.round(value * 100) / 100;
  const shape: number[][] = [];
  points.forEach((p, i) => {
    const before = normal(points[(i + points.length - 1) % points.length], p);
    const after = normal(p, points[(i + 1) % points.length]);
    // Around the corner from the normal of the edge before it to the normal of the edge after it
    let turn = after - before;
    while (turn < 0) turn += 2 * Math.PI;
    while (turn >= 2 * Math.PI) turn -= 2 * Math.PI;
    // Straight on (a rounding error below 0 is not a whole turn)
    if (turn > 2 * Math.PI - 1e-9) turn = 0;
    const steps = Math.max(1, Math.ceil(turn / ARC_STEP));
    for (let step = 0; step <= steps; step++) {
      const angle = before + (turn * step) / steps;
      shape.push([round(p[0] + borderMm * Math.cos(angle)), round(p[1] + borderMm * Math.sin(angle))]);
    }
  });
  return shape;
};
