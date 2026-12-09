// The pages of an OCAD course and the place of its control description, chosen as well as possible: as few pages as
// possible around each part of the course (at least COURSE_MARGIN_MM to the edge of the map). A course that doesn't fit
// on one page is split along the course at controls, so that every leg is whole on a page, and each page is put around
// its piece of the course with TARGET_MARGIN_M on the ground to the edge of the map when it fits: the pages overlap as
// much as possible. The pages are moved so that the control description (on every page) covers as little of the course
// as possible. Without the controls (courses saved before) what is drawn is split by straight lines in any direction
// instead, never in a grid unless it needs more than 3 pages. The course is drawn in 1 mm pixels to see where it is.
// Runs in the browser (canvas).
import {
  ICourseDescriptionPlace,
  ICoursePageAd,
  ICourseWhiteArea,
  ICoursePrintLayout,
  ICoursePrintPage,
  IMapLayout,
  MapOrientation,
  mapOrientations,
  MapPaper
} from '../../../models/mapExportModel';
import { latOf } from '../mapExportHelper';
import { blackAndWhite } from './ocadDescription';

export interface IPrintPart {
  /** Google Mercator (left, bottom, right, top) */
  extent: [number, number, number, number];
  svg: string;
  /** The control description, or the legend of tracks (corner: only in a corner of the map) */
  description?: { svg: string; rows: number; corner?: boolean } | null;
  /** The start, the controls and the finish in the order of the course, Google Mercator (none in older courses) */
  points?: [number, number][];
}

export interface ILayoutOptions {
  maxCols: number;
  maxRows: number;
  overlapMm: number;
}

/** The height of a row of the control description on the paper */
export const DEFAULT_ROW_MM = 6;

export const MIN_ROW_MM = 3;

export const MAX_ROW_MM = 12;

export const DESCRIPTION_COLUMNS = 8;

/** At least this much (mm on the paper) from the course to the edge of the map */
export const COURSE_MARGIN_MM = 5;

/** This much on the ground (m) from the course to the edge of the map when it fits */
export const TARGET_MARGIN_M = 300;

// An extra page (in the grid) is worth this much of the course (mm²) under the control description
const PAGE_COST = 200;

// Each mm missing of the target margin costs as much as this much of the course (mm²) under the control description
const MARGIN_COST = 1;

// Each mm² of the control description inside the extent of the course costs this much (better outside the course)
const EXTENT_COST = 0.03;

// How far (mm) from a control its circle and number are drawn
const CONTROL_RADIUS_MM = 4;

// Without the controls: the course in cells this large (mm), split in this many directions at this many places, at most
// this many pages (more in a grid)
const SPLIT_CELL_MM = 2;

const SPLIT_DIRECTIONS = 12;

const SPLIT_CUTS = 10;

const MAX_SPLIT_PAGES = 3;

// The control description keeps this much (mm) from the course
const DESCRIPTION_GAP_MM = 1;

// The control description keeps this much (mm) from the copyright and what the frame draws over the map
const RESERVED_GAP_MM = 0.5;

/** Google Mercator meters per mm on the paper at the y (mercator) */
export const metersPerMm = (scale: number, y: number) => scale / 1000 / Math.cos((latOf(y) * Math.PI) / 180);

/** The course as a picture (an SVG data url) of the extent, width pixels across */
export const courseImageUrl = (
  svg: string,
  origin: [number, number],
  [left, bottom, right, top]: [number, number, number, number],
  width: number,
  background = false
) => {
  const viewBox = [left - origin[0], origin[1] - top, right - left, top - bottom];
  const height = Math.max(1, Math.round((width * (top - bottom)) / (right - left)));
  return (
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(' ')}" width="${width}" height="${height}">` +
        (background
          ? `<rect x="${viewBox[0]}" y="${viewBox[1]}" width="${viewBox[2]}" height="${viewBox[3]}" fill="#ffffff"/>`
          : '') +
        `${svg}</svg>`
    )
  );
};

/** The white edge around the control description (mm) */
export const DESCRIPTION_PAD_MM = 2;
/** The control description in at most this many columns */
export const MAX_DESCRIPTION_COLUMNS = 4;

/** The rows in each column of the control description (the last one can have fewer) and the number of columns */
export const descriptionColumns = (rows: number, rowsPerColumn?: number) => {
  const per = Math.max(1, Math.ceil(rows / MAX_DESCRIPTION_COLUMNS), Math.min(rows, Math.round(rowsPerColumn ?? rows)));
  return { per, count: Math.ceil(rows / per) };
};

/** The size (mm) of the control description with its white edge */
export const descriptionSizeMm = (rows: number, rowMm: number, rowsPerColumn?: number) => {
  const { per, count } = descriptionColumns(rows, rowsPerColumn);
  return {
    width: count * DESCRIPTION_COLUMNS * rowMm + 2 * DESCRIPTION_PAD_MM,
    height: per * rowMm + 2 * DESCRIPTION_PAD_MM
  };
};

/**
 * The corner of the control description that is closest to a corner of the paper. It stays where it is when the
 * description gets larger or smaller, the first column is at its side and the columns are even at its edge, so the map
 * is seen in the opposite corner under a shorter last column.
 */
export type DescriptionAnchor = 'tl' | 'tr' | 'bl' | 'br';

/** The paper around the map of a page: the map is mapX, mapY (mm) from the upper left corner of the paper */
type PaperOfMap = Pick<IMapLayout, 'mapWidth' | 'mapHeight' | 'mapX' | 'mapY' | 'pageWidth' | 'pageHeight'>;

/**
 * The anchor of the control description at x, y (mm from the upper left corner of the map) with its size, the
 * preferred one when it is as close (e.g. the anchor before, when the description fills the map in one direction)
 */
export const descriptionAnchor = (
  x: number,
  y: number,
  width: number,
  height: number,
  paper: PaperOfMap,
  prefer: DescriptionAnchor = 'tl'
): DescriptionAnchor => {
  const left = (paper.mapX ?? 0) + x;
  const top = (paper.mapY ?? 0) + y;
  const right = (paper.pageWidth ?? paper.mapWidth) - left - width;
  const bottom = (paper.pageHeight ?? paper.mapHeight) - top - height;
  const corners: [DescriptionAnchor, number][] = [
    ['tl', Math.hypot(left, top)],
    ['tr', Math.hypot(right, top)],
    ['bl', Math.hypot(left, bottom)],
    ['br', Math.hypot(right, bottom)]
  ];
  corners.sort((a, b) => (a[0] === prefer ? -1 : b[0] === prefer ? 1 : 0));
  return corners.reduce((best, corner) => (corner[1] < best[1] - 0.01 ? corner : best))[0];
};

/**
 * Where the map is seen under a shorter last column (mm from the upper left corner of the white edge, [left, top,
 * right, bottom]): in the corner opposite to the anchor. Null when the columns are full.
 */
const descriptionNotchMm = (rows: number, rowMm: number, rowsPerColumn?: number, anchor: DescriptionAnchor = 'tl') => {
  const { per, count } = descriptionColumns(rows, rowsPerColumn);
  const { width, height } = descriptionSizeMm(rows, rowMm, rowsPerColumn);
  const lastRows = rows - (count - 1) * per;
  if (count === 1 || lastRows >= per) return null;
  const columnMm = DESCRIPTION_COLUMNS * rowMm;
  const notchHeight = (per - lastRows) * rowMm;
  const [left, right] = anchor[1] === 'r' ? [0, columnMm] : [width - columnMm, width];
  const [top, bottom] = anchor[0] === 'b' ? [0, notchHeight] : [height - notchHeight, height];
  return [left, top, right, bottom];
};

/**
 * The white of the control description (mm from the upper left corner of its white edge, [left, top, right, bottom]):
 * all of it, or with columns the full columns and the last column, which can be shorter, so the map is seen beside it
 */
export const descriptionRectsMm = (
  rows: number,
  rowMm: number,
  rowsPerColumn?: number,
  anchor: DescriptionAnchor = 'tl'
): number[][] => {
  const { width, height } = descriptionSizeMm(rows, rowMm, rowsPerColumn);
  const notch = descriptionNotchMm(rows, rowMm, rowsPerColumn, anchor);
  if (!notch) return [[0, 0, width, height]];
  const [left, top, right, bottom] = notch;
  const columnMm = right - left;
  // The full columns, then the last column
  return [
    left === 0 ? [columnMm, 0, width, height] : [0, 0, width - columnMm, height],
    top === 0 ? [left, bottom, right, height] : [left, 0, right, top]
  ];
};

/** The outline of the white of the control description (mm from the upper left corner of its white edge) */
export const descriptionOutlineMm = (
  rows: number,
  rowMm: number,
  rowsPerColumn?: number,
  anchor: DescriptionAnchor = 'tl'
): number[][] => {
  const { width: w, height: h } = descriptionSizeMm(rows, rowMm, rowsPerColumn);
  const notch = descriptionNotchMm(rows, rowMm, rowsPerColumn, anchor);
  // Clockwise from the upper left corner, the corner of the notch goes around it
  const corners = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h]
  ];
  const outline = corners.flatMap(([x, y]) => {
    if (!notch) return [[x, y]];
    const [l, t, r, b] = notch;
    if (x === l && y === t)
      return [
        [l, b],
        [r, b],
        [r, t]
      ];
    if (x === r && y === t)
      return [
        [l, t],
        [l, b],
        [r, b]
      ];
    if (x === r && y === b)
      return [
        [r, t],
        [l, t],
        [l, b]
      ];
    if (x === l && y === b)
      return [
        [r, b],
        [r, t],
        [l, t]
      ];
    return [[x, y]];
  });
  return [...outline, outline[0]];
};

const svgNumber = (value: number) => String(Math.round(value * 10000) / 10000);

/**
 * The control description in black and white, in its columns (each with a thick frame, the first at the side of the
 * anchor, even at its edge) on a white background with the white edge, in boxes from the upper left corner of the
 * white edge plus the edge (as the server draws it, mapExportDescriptionSvg)
 */
export const descriptionColumnsSvg = (
  description: { svg: string; rows: number },
  rowMm: number,
  rowsPerColumn?: number,
  id = 'descriptionColumn',
  anchor: DescriptionAnchor = 'tl'
) => {
  const { per, count } = descriptionColumns(description.rows, rowsPerColumn);
  const pad = DESCRIPTION_PAD_MM / rowMm;
  const svg = blackAndWhite(description.svg);
  const background = descriptionRectsMm(description.rows, rowMm, rowsPerColumn, anchor)
    .map(
      ([l, t, r, b]) =>
        `<rect x="${svgNumber(l / rowMm - pad)}" y="${svgNumber(t / rowMm - pad)}" width="${svgNumber((r - l) / rowMm)}" ` +
        `height="${svgNumber((b - t) / rowMm)}" fill="#ffffff"/>`
    )
    .join('');
  if (count === 1) return background + svg;
  let defs = '';
  let columns = '';
  for (let k = 0; k < count; k++) {
    const start = k * per;
    const height = Math.min(per, description.rows - start);
    const x = (anchor[1] === 'r' ? count - 1 - k : k) * DESCRIPTION_COLUMNS;
    const y = (anchor[0] === 'b' ? per - height : 0) - start;
    const box = `x="0" y="${start}" width="${DESCRIPTION_COLUMNS}" height="${height}"`;
    defs += `<clipPath id="${id}${k}"><rect ${box}/></clipPath>`;
    columns +=
      `<g transform="translate(${x} ${y})"><g clip-path="url(#${id}${k})">${svg}</g>` +
      `<rect ${box} fill="none" stroke="#000000" stroke-width="0.1"/></g>`;
  }
  return `<defs>${defs}</defs>${background}${columns}`;
};

/** The control description as a picture (an SVG data url) with its white edge, pixels for each mm */
export const descriptionImageUrl = (
  description: { svg: string; rows: number },
  rowMm: number,
  rowsPerColumn?: number,
  pixelsPerMm = 8,
  anchor: DescriptionAnchor = 'tl'
) => {
  const { width, height } = descriptionSizeMm(description.rows, rowMm, rowsPerColumn);
  const pad = DESCRIPTION_PAD_MM / rowMm;
  return (
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${svgNumber(-pad)} ${svgNumber(-pad)} ${svgNumber(width / rowMm)} ` +
        `${svgNumber(height / rowMm)}" width="${Math.round(width * pixelsPerMm)}" height="${Math.round(height * pixelsPerMm)}">` +
        `${descriptionColumnsSvg(description, rowMm, rowsPerColumn, 'descriptionColumn', anchor)}</svg>`
    )
  );
};

/** The map of a page in a frame, the part of the frame clamps need */
type FrameMap = Pick<IMapLayout, 'mapWidth' | 'mapHeight' | 'mapX' | 'mapY' | 'pageWidth' | 'pageHeight'>;

/**
 * The control description on the map in a frame as the server prints it: smaller when it doesn't fit, moved inside the
 * map, then moved as the admin did in the frame (frameId), inside the paper (it can be over the frame). The upper left
 * corner of its white edge (mm from the upper left corner of the map), its row height, size and anchor.
 */
export const descriptionInFrame = (place: ICourseDescriptionPlace, rows: number, frame: FrameMap, frameId?: string) => {
  const rowMm = fittingRowMm(place.rowMm, rows, frame, place.rowsPerColumn);
  const { width, height } = descriptionSizeMm(rows, rowMm, place.rowsPerColumn);
  // Smaller in a smaller map: the anchor stays
  const full = descriptionSizeMm(rows, place.rowMm, place.rowsPerColumn);
  const anchorBefore = descriptionAnchor(place.x, place.y, full.width, full.height, frame);
  const fittedX = place.x + (anchorBefore[1] === 'r' ? full.width - width : 0);
  const fittedY = place.y + (anchorBefore[0] === 'b' ? full.height - height : 0);
  const baseX = Math.max(0, Math.min(fittedX, frame.mapWidth - width));
  const baseY = Math.max(0, Math.min(fittedY, frame.mapHeight - height));
  const shift = frameId ? place.frames?.[frameId] : undefined;
  const mapX = frame.mapX ?? 0;
  const mapY = frame.mapY ?? 0;
  const x = shift ? Math.max(-mapX, Math.min(baseX + shift.dx, frame.pageWidth - mapX - width)) : baseX;
  const y = shift ? Math.max(-mapY, Math.min(baseY + shift.dy, frame.pageHeight - mapY - height)) : baseY;
  return {
    x,
    y,
    baseX,
    baseY,
    rowMm,
    width,
    height,
    anchor: descriptionAnchor(x, y, width, height, frame, anchorBefore)
  };
};

/** The corners of a white area in a frame (moved as the admin did in it), Google Mercator */
export const whiteAreaInFrame = (area: ICourseWhiteArea, frameId?: string) => {
  const shift = frameId ? area.frames?.[frameId] : undefined;
  return shift ? area.points.map(([x, y]) => [x + shift.dx, y + shift.dy]) : area.points;
};

/** The white edge around an advertisement (mm), on a white background */
export const AD_BORDER_MM = 5;

/**
 * The width (mm) of an advertisement dropped on a page. The same picture gets the width it has nearest: on the page,
 * else on the course, else on another course of the package. Another picture covers as much as the average of the
 * advertisements on the page, else on the course, else in the package. Else a quarter of the map. At most as large as
 * the map (with the white edge). The scopes are the advertisements as they are placed (not moved in a frame).
 */
export const defaultAdWidth = (
  adId: number,
  aspectOf: (adId: number) => number | undefined,
  scopes: Pick<ICoursePageAd, 'adId' | 'width'>[][],
  map: { mapWidth: number; mapHeight: number }
) => {
  const aspect = aspectOf(adId) ?? 1;
  const largest = Math.min(map.mapWidth - 2 * AD_BORDER_MM, (map.mapHeight - 2 * AD_BORDER_MM) / aspect);
  const fit = (width: number) => Math.round(Math.max(5, Math.min(largest, width)) * 10) / 10;
  for (const ads of scopes) {
    const same = ads.filter(ad => ad.adId === adId);
    if (same.length > 0) return Math.min(largest, same[same.length - 1].width);
  }
  for (const ads of scopes) {
    const areas = ads.flatMap(ad => {
      const other = aspectOf(ad.adId);
      return other === undefined ? [] : [ad.width * ad.width * other];
    });
    if (areas.length > 0) return fit(Math.sqrt(areas.reduce((sum, area) => sum + area, 0) / areas.length / aspect));
  }
  return fit(map.mapWidth / 4);
};

/** Half the width and height of the box around a turned rectangle */
export const turnedHalfSize = (width: number, height: number, rotation: number) => {
  const a = (rotation * Math.PI) / 180;
  return {
    halfWidth: (Math.abs(width * Math.cos(a)) + Math.abs(height * Math.sin(a))) / 2,
    halfHeight: (Math.abs(width * Math.sin(a)) + Math.abs(height * Math.cos(a))) / 2
  };
};

/**
 * An advertisement on the map in a frame as the server prints it: with its white edge moved inside the map, then
 * moved, larger and turned as the admin did in the frame (frameId), inside the paper. Its middle (mm from the upper
 * left corner of the map), width, height (the picture, without the white edge) and rotation (degrees clockwise).
 */
/**
 * The advertisement is on the page in the frame: not when it was removed in that frame or belongs to another frame.
 * Without a frame (placed for all frames) only the ones of all frames.
 */
export const adShownInFrame = (ad: Pick<ICoursePageAd, 'onlyFrame' | 'hiddenFrames'>, frameId?: string) =>
  frameId ? (!ad.onlyFrame || ad.onlyFrame === frameId) && !ad.hiddenFrames?.includes(frameId) : !ad.onlyFrame;

export const adInFrame = (ad: ICoursePageAd, aspect: number, frame: FrameMap, frameId?: string) => {
  const clamp = (value: number, min: number, max: number) =>
    min > max ? (min + max) / 2 : Math.max(min, Math.min(value, max));
  // The picture with its white edge
  const border = 2 * AD_BORDER_MM;
  const base = turnedHalfSize(ad.width + border, ad.width * aspect + border, ad.rotation);
  const baseX = clamp(ad.x, base.halfWidth, frame.mapWidth - base.halfWidth);
  const baseY = clamp(ad.y, base.halfHeight, frame.mapHeight - base.halfHeight);
  const shift = frameId ? ad.frames?.[frameId] : undefined;
  if (!shift)
    return { x: baseX, y: baseY, baseX, baseY, width: ad.width, height: ad.width * aspect, rotation: ad.rotation };
  const width = ad.width * (shift.scale ?? 1);
  const rotation = ad.rotation + (shift.rotation ?? 0);
  const { halfWidth, halfHeight } = turnedHalfSize(width + border, width * aspect + border, rotation);
  const mapX = frame.mapX ?? 0;
  const mapY = frame.mapY ?? 0;
  return {
    x: clamp(baseX + shift.dx, halfWidth - mapX, frame.pageWidth - mapX - halfWidth),
    y: clamp(baseY + shift.dy, halfHeight - mapY, frame.pageHeight - mapY - halfHeight),
    baseX,
    baseY,
    width,
    height: width * aspect,
    rotation
  };
};

/** Where the course is drawn, in 1 mm pixels from (left, top) in mercator: a summed-area table of the drawn pixels */
interface IInk {
  left: number;
  top: number;
  metersPerMm: number;
  width: number;
  height: number;
  sum: Int32Array;
  /** What is drawn of the course (the extent of the part), mm from the upper left corner (x0, y0, x1, y1) */
  course: [number, number, number, number];
}

const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The course could not be drawn'));
    image.src = url;
  });

/** The course drawn in 1 mm pixels, with padMm around it */
const inkOf = async (part: IPrintPart, origin: [number, number], scale: number, padMm: number): Promise<IInk> => {
  const [l, b, r, t] = part.extent;
  const mpm = metersPerMm(scale, (b + t) / 2);
  const width = Math.ceil((r - l) / mpm + 2 * padMm);
  const height = Math.ceil((t - b) / mpm + 2 * padMm);
  const left = l - padMm * mpm;
  const top = t + padMm * mpm;
  const image = await loadImage(
    courseImageUrl(part.svg, origin, [left, top - height * mpm, left + width * mpm, top], width)
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No canvas');
  context.drawImage(image, 0, 0, width, height);
  const data = context.getImageData(0, 0, width, height).data;
  const sum = new Int32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += data[(y * width + x) * 4 + 3] > 40 ? 1 : 0;
      sum[(y + 1) * (width + 1) + x + 1] = sum[y * (width + 1) + x + 1] + row;
    }
  }
  const course: [number, number, number, number] = [padMm, padMm, padMm + (r - l) / mpm, padMm + (t - b) / mpm];
  return { left, top, metersPerMm: mpm, width, height, sum, course };
};

/** How much of the course (mm²) is in the rectangle (mm from the upper left corner of the ink) */
const inkIn = (ink: IInk, x0: number, y0: number, x1: number, y1: number) => {
  const w = ink.width + 1;
  const ax = Math.max(0, Math.min(ink.width, Math.floor(x0)));
  const ay = Math.max(0, Math.min(ink.height, Math.floor(y0)));
  const bx = Math.max(0, Math.min(ink.width, Math.ceil(x1)));
  const by = Math.max(0, Math.min(ink.height, Math.ceil(y1)));
  return ink.sum[by * w + bx] - ink.sum[ay * w + bx] - ink.sum[by * w + ax] + ink.sum[ay * w + ax];
};

/** Values from 0 to max, at most count of them, about step apart */
const steps = (max: number, step: number, count: number) => {
  if (max <= 0) return [0];
  const n = Math.min(count, Math.floor(max / step) + 1);
  return n <= 1 ? [max / 2] : Array.from({ length: n }, (_, i) => (max * i) / (n - 1));
};

/** The row height of the control description (in its columns, with its white edge) that fits on the map */
export const fittingRowMm = (
  rowMm: number,
  rows: number,
  layout: Pick<IMapLayout, 'mapWidth' | 'mapHeight'>,
  rowsPerColumn?: number
) => {
  const { per, count } = descriptionColumns(rows, rowsPerColumn);
  return Math.max(
    MIN_ROW_MM / 2,
    Math.min(
      rowMm,
      (layout.mapWidth - 2 * DESCRIPTION_PAD_MM) / (count * DESCRIPTION_COLUMNS),
      (layout.mapHeight - 2 * DESCRIPTION_PAD_MM) / per
    )
  );
};

/** The best place of the control description on a page (mm from the upper left corner of the map) and its cost */
const bestDescriptionPlace = (
  ink: IInk,
  pageLeft: number,
  pageTop: number,
  layout: Pick<IMapLayout, 'mapWidth' | 'mapHeight' | 'mapX' | 'mapY' | 'pageWidth' | 'pageHeight' | 'reserved'>,
  rows: number,
  rowMm: number,
  step = 4,
  rowsPerColumn?: number,
  corner = false
) => {
  const { width: w, height: h } = descriptionSizeMm(rows, rowMm, rowsPerColumn);
  // The map is seen beside a shorter last column, in the corner opposite to the anchor
  const rectsOf = Object.fromEntries(
    (['tl', 'tr', 'bl', 'br'] as DescriptionAnchor[]).map(anchor => [
      anchor,
      descriptionRectsMm(rows, rowMm, rowsPerColumn, anchor)
    ])
  );
  const freeX = layout.mapWidth - w;
  const freeY = layout.mapHeight - h;
  const [cx0, cy0, cx1, cy1] = ink.course;
  const reserved = (layout.reserved ?? []).map(([l, t, r, b]) => [
    l - RESERVED_GAP_MM,
    t - RESERVED_GAP_MM,
    r + RESERVED_GAP_MM,
    b + RESERVED_GAP_MM
  ]);
  let best: { place: ICourseDescriptionPlace; cost: number } | null = null;
  const tryPlace = (x: number, y: number) => {
    if (x < 0 || y < 0 || x > freeX || y > freeY) return;
    const rects = rectsOf[descriptionAnchor(x, y, w, h, layout)];
    // Never over the copyright or what the frame draws over the map (unless there is no other place)
    const blocked = reserved.some(([l, t, r, b]) =>
      rects.some(([rl, rt, rr, rb]) => x + rl < r && x + rr > l && y + rt < b && y + rb > t)
    );
    const x0 = pageLeft + x;
    const y0 = pageTop + y;
    let covered = 0;
    // Better outside of what is drawn of the course
    let inside = 0;
    rects.forEach(([rl, rt, rr, rb]) => {
      // The gap on every side of the outline, not where the two rectangles meet
      const gap = DESCRIPTION_GAP_MM;
      covered += inkIn(
        ink,
        x0 + rl - (rl === 0 ? gap : 0),
        y0 + rt - gap,
        x0 + rr + (rr === w ? gap : 0),
        y0 + rb + gap
      );
      inside +=
        Math.max(0, Math.min(x0 + rr, cx1) - Math.max(x0 + rl, cx0)) *
        Math.max(0, Math.min(y0 + rb, cy1) - Math.max(y0 + rt, cy0));
    });
    // In a corner or at an edge when it is as good
    const cost =
      (blocked ? 1e9 : 0) + covered + EXTENT_COST * inside + 0.001 * (Math.min(x, freeX - x) + Math.min(y, freeY - y));
    if (!best || cost < best.cost)
      best = { place: rowsPerColumn ? { x, y, rowMm, rowsPerColumn } : { x, y, rowMm }, cost };
  };
  if (corner) {
    // In a corner of the map, or along its edge right beside what it must not cover there
    [
      [0, 0],
      [freeX, 0],
      [0, freeY],
      [freeX, freeY]
    ].forEach(([x, y]) => {
      tryPlace(x, y);
      reserved.forEach(([l, t, r, b]) => {
        tryPlace(x, t - h);
        tryPlace(x, b);
        tryPlace(l - w, y);
        tryPlace(r, y);
      });
    });
    if (best) return best;
  }
  // Every step mm, and right beside what it must not cover (as close as possible in a corner), then every mm around
  // the best place
  const xs = [...steps(freeX, step, 100), ...reserved.flatMap(([l, , r]) => [l - w, r])];
  const ys = [...steps(freeY, step, 100), ...reserved.flatMap(([, t, , b]) => [t - h, b])];
  for (const x of xs) for (const y of ys) tryPlace(x, y);
  const { x: bx, y: by } = best!.place;
  const near = step <= 4 ? 3 : 0;
  for (let dx = -near; dx <= near; dx++)
    for (let dy = -near; dy <= near; dy++) {
      const x = bx + dx;
      const y = by + dy;
      tryPlace(x, y);
    }
  return best!;
};

interface IPartLayout {
  pages: ICoursePrintPage[];
  cost: number;
}

/**
 * The best pages of a part in a grid in the orientation (when the controls of the course aren't known), null when it
 * needs more than the most pages. The pages overlap as much as possible, with up to target mm around the course.
 */

const layoutPart = (
  part: IPrintPart,
  partIndex: number,
  ink: IInk,
  layout: IMapLayout,
  options: ILayoutOptions,
  target: number
): IPartLayout | null => {
  const [x0, y0, x1, y1] = ink.course;
  const mpm = ink.metersPerMm;
  const W = layout.mapWidth;
  const H = layout.mapHeight;
  const overlap = options.overlapMm;
  const courseWidth = x1 - x0;
  const courseHeight = y1 - y0;
  const cols = Math.max(1, Math.ceil((courseWidth + 2 * COURSE_MARGIN_MM - overlap) / (W - overlap) - 1e-9));
  const rows = Math.max(1, Math.ceil((courseHeight + 2 * COURSE_MARGIN_MM - overlap) / (H - overlap) - 1e-9));
  if (cols > options.maxCols || rows > options.maxRows) return null;
  // As much margin as fits (up to the target), the pages spread over the course and the margin: the most overlap
  const spread = (count: number, size: number, course: number) => {
    if (count === 1) return { step: 0, grid: size };
    const margin = Math.min(target, (size + (count - 1) * (size - overlap) - course) / 2);
    const grid = Math.max(size, course + 2 * margin);
    return { step: (grid - size) / (count - 1), grid };
  };
  const { step: stepX, grid: gridWidth } = spread(cols, W, courseWidth);
  const { step: stepY, grid: gridHeight } = spread(rows, H, courseHeight);
  const descriptionRows = part.description?.rows ?? 0;
  const rowMm = fittingRowMm(DEFAULT_ROW_MM, descriptionRows, layout);
  // The grid moved over the course, at least COURSE_MARGIN_MM around it
  const slackX = gridWidth - courseWidth - 2 * COURSE_MARGIN_MM;
  const slackY = gridHeight - courseHeight - 2 * COURSE_MARGIN_MM;
  const shiftsX = part.description ? steps(slackX, 4, 7) : [slackX / 2];
  const shiftsY = part.description ? steps(slackY, 4, 7) : [slackY / 2];
  let best: IPartLayout | null = null;
  shiftsX.forEach(sx =>
    shiftsY.forEach(sy => {
      const gridLeft = x0 - COURSE_MARGIN_MM - sx;
      const gridTop = y0 - COURSE_MARGIN_MM - sy;
      const places: (ICourseDescriptionPlace | null)[] = [];
      let covered = 0;
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          if (!part.description) {
            places.push(null);
            continue;
          }
          const found = bestDescriptionPlace(
            ink,
            gridLeft + i * stepX,
            gridTop + j * stepY,
            layout,
            descriptionRows,
            rowMm,
            4,
            undefined,
            !!part.description.corner
          );
          places.push(found.place);
          covered += found.cost;
        }
      // The course in the middle of the pages when the control descriptions cover as much
      const offCenter = Math.abs(sx - slackX / 2) + Math.abs(sy - slackY / 2);
      const cost = covered + cols * rows * PAGE_COST + offCenter;
      if (best && cost >= best.cost) return;
      const pages: ICoursePrintPage[] = [];
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++)
          pages.push({
            part: partIndex,
            orientation: layout.orientation,
            x: ink.left + (gridLeft + i * stepX + W / 2) * mpm,
            y: ink.top - (gridTop + j * stepY + H / 2) * mpm,
            description: places[j * cols + i]
          });
      best = { pages, cost };
    })
  );
  return best;
};

/** What is missing (mm) of the target margin of a page with the centre (cx, cy) around the box (x0, y0, x1, y1) */
const marginMiss = (
  box: [number, number, number, number],
  cx: number,
  cy: number,
  layout: IMapLayout,
  target: number
) => {
  const [x0, y0, x1, y1] = box;
  const margins = [
    x0 - (cx - layout.mapWidth / 2),
    cx + layout.mapWidth / 2 - x1,
    y0 - (cy - layout.mapHeight / 2),
    cy + layout.mapHeight / 2 - y1
  ];
  return margins.reduce((miss, margin) => miss + Math.max(0, target - margin), 0);
};

interface IPagePlace {
  layout: IMapLayout;
  /** The centre of the map, mm from the upper left corner of the ink */
  cx: number;
  cy: number;
  place: ICourseDescriptionPlace | null;
  cost: number;
}

/**
 * The best page around a box of the course: the orientation, moved around the box (at least COURSE_MARGIN_MM from the
 * edge) for the target margin and a control description that covers as little of the course as possible. Roughly
 * (fewer places tried) or finely. Null when the box doesn't fit on a page.
 */

const bestPageAround = (
  part: IPrintPart,
  ink: IInk,
  box: [number, number, number, number],
  layouts: IMapLayout[],
  target: number,
  fine: boolean
): IPagePlace | null => {
  const [x0, y0, x1, y1] = box;
  const centreX = (x0 + x1) / 2;
  const centreY = (y0 + y1) / 2;
  const rows = part.description?.rows ?? 0;
  let best: IPagePlace | null = null;
  layouts.forEach(layout => {
    const W = layout.mapWidth;
    const H = layout.mapHeight;
    const slackX = W - (x1 - x0) - 2 * COURSE_MARGIN_MM;
    const slackY = H - (y1 - y0) - 2 * COURSE_MARGIN_MM;
    if (slackX < 0 || slackY < 0) return;
    const rowMm = fittingRowMm(DEFAULT_ROW_MM, rows, layout);
    const tryCentre = (cx: number, cy: number) => {
      const found = part.description
        ? bestDescriptionPlace(
            ink,
            cx - W / 2,
            cy - H / 2,
            layout,
            rows,
            rowMm,
            fine ? 4 : 8,
            undefined,
            !!part.description.corner
          )
        : null;
      const cost =
        (found?.cost ?? 0) +
        MARGIN_COST * marginMiss(box, cx, cy, layout, target) +
        0.001 * (Math.abs(cx - centreX) + Math.abs(cy - centreY));
      if (!best || cost < best.cost) best = { layout, cx, cy, place: found?.place ?? null, cost };
    };
    tryCentre(centreX, centreY);
    if (!part.description) return;
    const startX = x1 + COURSE_MARGIN_MM - W / 2;
    const startY = y1 + COURSE_MARGIN_MM - H / 2;
    for (const sx of steps(slackX, fine ? 4 : 10, fine ? 11 : 6))
      for (const sy of steps(slackY, fine ? 4 : 10, fine ? 11 : 6)) tryCentre(startX + sx, startY + sy);
  });
  return best;
};

/**
 * The pages of a part split along the course at controls: a piece of the course ends and the next begins at the same
 * control, so that every leg is whole on a page. As few pages as possible, then each page in the orientation and place
 * where it has the target margin and its control description covers as little of the course as possible. Null when
 * the controls aren't known or it can't be split so.
 */

const layoutAlongCourse = (
  part: IPrintPart,
  partIndex: number,
  ink: IInk,
  pageLayouts: IMapLayout[],
  options: ILayoutOptions,
  target: number
): IPartLayout | null => {
  if (!part.points || part.points.length === 0 || pageLayouts.length === 0) return null;
  const mpm = ink.metersPerMm;
  const points = part.points.map(([x, y]) => [(x - ink.left) / mpm, (ink.top - y) / mpm]);
  const last = points.length - 1;
  const maxPages = Math.min(Math.max(1, last), Math.max(1, options.maxCols * options.maxRows));
  const boxOf = (from: number, to: number): [number, number, number, number] => {
    const piece = points.slice(from, to + 1);
    return [
      Math.min(...piece.map(p => p[0])) - CONTROL_RADIUS_MM,
      Math.min(...piece.map(p => p[1])) - CONTROL_RADIUS_MM,
      Math.max(...piece.map(p => p[0])) + CONTROL_RADIUS_MM,
      Math.max(...piece.map(p => p[1])) + CONTROL_RADIUS_MM
    ];
  };
  const rough = new Map<string, IPagePlace | null>();
  const roughPage = (i: number, j: number) => {
    const key = `${i}:${j}`;
    if (!rough.has(key)) rough.set(key, bestPageAround(part, ink, boxOf(i, j), pageLayouts, target, false));
    return rough.get(key)!;
  };
  // cost[n][j]: the least cost of the points 0..j on n pages, the piece of the last page from from[n][j]
  const cost: number[][] = [points.map((_, j) => (j === 0 ? 0 : Infinity))];
  const from: number[][] = [];
  let pageCount = 0;
  for (let n = 1; n <= maxPages && pageCount === 0; n++) {
    cost[n] = points.map(() => Infinity);
    from[n] = points.map(() => -1);
    for (let j = last === 0 ? 0 : 1; j <= last; j++)
      for (let i = 0; i < Math.max(1, j); i++) {
        if (cost[n - 1][i] === Infinity) continue;
        const page = roughPage(i, j);
        if (!page || cost[n - 1][i] + page.cost >= cost[n][j]) continue;
        cost[n][j] = cost[n - 1][i] + page.cost;
        from[n][j] = i;
      }
    if (cost[n][last] < Infinity) pageCount = n;
  }
  if (pageCount === 0) return null;
  const pieces: [number, number][] = [];
  for (let n = pageCount, j = last; n > 0; n--) {
    pieces.unshift([from[n][j], j]);
    j = from[n][j];
  }
  // Each page finely
  let total = 0;
  const pages = pieces.map(([i, j]): ICoursePrintPage => {
    const page = bestPageAround(part, ink, boxOf(i, j), pageLayouts, target, true)!;
    total += page.cost;
    return {
      part: partIndex,
      orientation: page.layout.orientation,
      x: ink.left + page.cx * mpm,
      y: ink.top - page.cy * mpm,
      description: page.place
    };
  });
  return { pages, cost: total + pages.length * PAGE_COST };
};

/**
 * The pages of a part when the controls aren't known (courses saved before): what is drawn of the course is split in
 * pieces by straight lines in any direction, as few pieces as possible that each fit on a page with the most margin
 * (up to the target), and each page is put around its piece as along the course. Null when it needs more than
 * MAX_SPLIT_PAGES pages.
 */

const layoutBySplitting = (
  part: IPrintPart,
  partIndex: number,
  ink: IInk,
  pageLayouts: IMapLayout[],
  options: ILayoutOptions,
  target: number
): IPartLayout | null => {
  if (pageLayouts.length === 0) return null;
  const mpm = ink.metersPerMm;
  // What is drawn, in cells of SPLIT_CELL_MM
  const [x0, y0, x1, y1] = ink.course;
  const cells: [number, number][] = [];
  for (let y = Math.floor(y0); y < y1; y += SPLIT_CELL_MM)
    for (let x = Math.floor(x0); x < x1; x += SPLIT_CELL_MM)
      if (inkIn(ink, x, y, x + SPLIT_CELL_MM, y + SPLIT_CELL_MM) > 0) cells.push([x, y]);
  if (cells.length === 0) return null;
  const boxOf = (piece: [number, number][]): [number, number, number, number] => {
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    piece.forEach(([x, y]) => {
      l = Math.min(l, x);
      t = Math.min(t, y);
      r = Math.max(r, x + SPLIT_CELL_MM);
      b = Math.max(b, y + SPLIT_CELL_MM);
    });
    return [l, t, r, b];
  };
  // The least missing margin of a page around the piece, Infinity when it doesn't fit
  const pieceCost = (piece: [number, number][]) => {
    const box = boxOf(piece);
    const [l, t, r, b] = box;
    return pageLayouts.reduce(
      (best, layout) =>
        r - l > layout.mapWidth - 2 * COURSE_MARGIN_MM || b - t > layout.mapHeight - 2 * COURSE_MARGIN_MM
          ? best
          : Math.min(best, marginMiss(box, (l + r) / 2, (t + b) / 2, layout, target)),
      Infinity
    );
  };
  const directions = Array.from({ length: SPLIT_DIRECTIONS }, (_, i) => (i * Math.PI) / SPLIT_DIRECTIONS);
  // The best split of the piece in count pieces
  const split = (piece: [number, number][], count: number): { cost: number; pieces: [number, number][][] } => {
    if (count === 1) return { cost: pieceCost(piece), pieces: [piece] };
    let best: { cost: number; pieces: [number, number][][] } = { cost: Infinity, pieces: [] };
    if (piece.length < count) return best;
    directions.forEach(angle => {
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      const sorted = [...piece].sort((a, b) => a[0] * dx + a[1] * dy - (b[0] * dx + b[1] * dy));
      for (let cut = 1; cut < SPLIT_CUTS; cut++) {
        const at = Math.round((sorted.length * cut) / SPLIT_CUTS);
        if (at < 1 || at >= sorted.length) continue;
        const first = sorted.slice(0, at);
        const second = sorted.slice(at);
        for (let k = 1; k < count; k++) {
          const a = split(first, k);
          if (a.cost >= best.cost) continue;
          const b = split(second, count - k);
          if (a.cost + b.cost < best.cost) best = { cost: a.cost + b.cost, pieces: [...a.pieces, ...b.pieces] };
        }
      }
    });
    return best;
  };
  const maxPages = Math.min(MAX_SPLIT_PAGES, Math.max(1, options.maxCols * options.maxRows));
  for (let count = 1; count <= maxPages; count++) {
    const found = split(cells, count);
    if (found.cost === Infinity) continue;
    let total = 0;
    const pages = found.pieces.map((piece): ICoursePrintPage => {
      const page = bestPageAround(part, ink, boxOf(piece), pageLayouts, target, true)!;
      total += page.cost;
      return {
        part: partIndex,
        orientation: page.layout.orientation,
        x: ink.left + page.cx * mpm,
        y: ink.top - page.cy * mpm,
        description: page.place
      };
    });
    return { pages, cost: total + pages.length * PAGE_COST };
  }
  return null;
};

/** Draws the parts once for each scale, for all papers and orientations */
export class CourseInk {
  private cache = new Map<string, Promise<IInk>>();
  constructor(
    private parts: IPrintPart[],
    private origin: [number, number],
    /** As much around the course as the largest map on a page */
    private padMm: number
  ) {}
  get pad() {
    return this.padMm;
  }
  of(partIndex: number, scale: number) {
    const key = `${partIndex}:${scale}`;
    let ink = this.cache.get(key);
    if (!ink) {
      ink = inkOf(this.parts[partIndex], this.origin, scale, this.padMm);
      this.cache.set(key, ink);
    }
    return ink;
  }
}

/** The pages of the course in the scale on the paper, in the orientation when it is given. Null when it doesn't fit. */
export const autoCourseLayout = async (
  parts: IPrintPart[],
  ink: CourseInk,
  scale: number,
  paper: MapPaper,
  layouts: IMapLayout[],
  options: ILayoutOptions,
  orientation?: MapOrientation
): Promise<ICoursePrintLayout | null> => {
  const inks = await Promise.all(parts.map((_, index) => ink.of(index, scale)));
  const pageLayouts = (orientation ? [orientation] : mapOrientations)
    .map(o => layouts.find(l => l.paper === paper && l.orientation === o))
    .filter((layout): layout is IMapLayout => !!layout);
  if (pageLayouts.length === 0) return null;
  const target = Math.max(COURSE_MARGIN_MM, (TARGET_MARGIN_M * 1000) / scale);
  const partLayouts = parts.map((part, index) => {
    // Split along the course, or in pieces (older courses without the controls, or a leg longer than a page)
    const along = layoutAlongCourse(part, index, inks[index], pageLayouts, options, target);
    if (along) return along;
    const grid = pageLayouts
      .map(layout => layoutPart(part, index, inks[index], layout, options, target))
      .reduce<IPartLayout | null>((best, found) => (found && (!best || found.cost < best.cost) ? found : best), null);
    // Without the controls: split in pieces in any direction, a grid when it needs too many pages
    const pieces = layoutBySplitting(part, index, inks[index], pageLayouts, options, target);
    return pieces && (!grid || pieces.pages.length <= grid.pages.length) ? pieces : grid;
  });
  if (partLayouts.some(partLayout => !partLayout)) return null;
  const pages = partLayouts.flatMap(partLayout => partLayout!.pages);
  // The orientation of most pages
  const landscapes = pages.filter(page => page.orientation === 'LANDSCAPE').length;
  const chosen: MapOrientation = orientation ?? (landscapes * 2 > pages.length ? 'LANDSCAPE' : 'PORTRAIT');
  return { scale, paper, orientation: chosen, pages };
};

/** The largest map on a page, mm (as much around the course is drawn) */
export const largestMapMm = (layouts: IMapLayout[]) =>
  layouts.reduce((size, layout) => Math.max(size, layout.mapWidth, layout.mapHeight), 0);

/** The best place of the control description of the part on the page (mm from the upper left corner of the map) */
export const autoDescriptionPlace = async (
  part: IPrintPart,
  partIndex: number,
  ink: CourseInk,
  scale: number,
  page: ICoursePrintPage,
  layout: IMapLayout,
  rowMm: number,
  rowsPerColumn?: number
): Promise<ICourseDescriptionPlace | null> => {
  if (!part.description) return null;
  const partInk = await ink.of(partIndex, scale);
  const mpm = partInk.metersPerMm;
  const pageLeft = (page.x - partInk.left) / mpm - layout.mapWidth / 2;
  const pageTop = (partInk.top - page.y) / mpm - layout.mapHeight / 2;
  return bestDescriptionPlace(
    partInk,
    pageLeft,
    pageTop,
    layout,
    part.description.rows,
    fittingRowMm(rowMm, part.description.rows, layout, rowsPerColumn),
    4,
    rowsPerColumn,
    !!part.description.corner
  ).place;
};
