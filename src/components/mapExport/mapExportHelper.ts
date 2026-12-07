/** The calculations of the map export, the same as php/include/mapExport.php (the server decides, this draws) */

import dayjs, { Dayjs } from 'dayjs';
import { IAnyLayer, IMapExportFrameProps, IMapTileLayerProps } from '../../models/mobxClubModel';
import {
  CourseControlType,
  ICourseControl,
  IMapLayout,
  IMapPackage,
  IMapPrintInfo,
  IMapPrices,
  IMapVectorTiles,
  IMapYears,
  MapOrientation,
  MapPaper,
  MapQuality
} from '../../models/mapExportModel';

const earthRadius = 6378137;
const halfWorld = Math.PI * earthRadius;

export const mercatorX = (lng: number) => (lng * Math.PI * earthRadius) / 180;
export const mercatorY = (lat: number) => {
  const clamped = Math.max(-85, Math.min(85, lat));
  return earthRadius * Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360));
};
export const lngOf = (x: number) => (x / earthRadius) * (180 / Math.PI);
export const latOf = (y: number) => (2 * Math.atan(Math.exp(y / earthRadius)) - Math.PI / 2) * (180 / Math.PI);

/** Mercator meters per pixel of the zoom level */
export const resolution = (zoom: number) => (2 * halfWorld) / (256 * Math.pow(2, zoom));

/** Dots per inch on the paper of the zoom level at the scale */
export const dpi = (zoom: number, scale: number, lat: number) =>
  (25.4 * scale) / (resolution(zoom) * Math.cos((lat * Math.PI) / 180) * 1000);

/**
 * The sharpness that is shown to the buyer: half of the pixels per inch (the tiles are anti-aliased raster, the
 * sharpness on the paper is about half), rounded to 25, at least 25
 */
export const sharpnessDpi = (zoom: number, scale: number, lat: number) =>
  Math.max(25, Math.round(dpi(zoom, scale, lat) / 2 / 25) * 25);

/**
 * About how many bytes a pixel of the map is in the PDF (lossless PNG compression), measured with the orienteering
 * maps of OK Orion: a higher zoom level has more pixels per symbol, which compress better
 */
const pdfBytesPerPixel: Record<number, number> = { 14: 1.8, 15: 1.5, 16: 1.2, 17: 0.9, 18: 0.8 };

const vectorTileLookups = new WeakMap<IMapVectorTiles, Map<string, [number, number, number]>>();

/** The vector tiles by "x/y": [kB, covered cells, covered percent] */
const vectorTileLookup = (vectors: IMapVectorTiles) => {
  let lookup = vectorTileLookups.get(vectors);
  if (!lookup) {
    lookup = new Map(vectors.tiles.map(([x, y, kB, cells, percent]) => [`${x}/${y}`, [kB, cells, percent]]));
    vectorTileLookups.set(vectors, lookup);
  }
  return lookup;
};

export interface IPageEstimate {
  /** About how large the page of the PDF is */
  megabytes: number;
  /** How much of the map of the page is vector graphics (0-1) */
  vectorShare: number;
}

/**
 * About how large one page of the PDF is (MB), the map of the layout at the zoom level and the scale, and the frame.
 * With the vector maps of the layer and the middle of the page (lng, lat), the zoom levels from their minZoom: every
 * vector tile the page touches is in the PDF, the PNG tiles only outside the cells the vector maps cover.
 */
export const pageEstimate = (
  layout: IMapLayout,
  zoom: number,
  scale: number,
  lat: number,
  lng?: number,
  vectors?: IMapVectorTiles
): IPageEstimate => {
  const metersPerPixel = resolution(zoom) * Math.cos((lat * Math.PI) / 180);
  let pixels =
    ((layout.mapWidth * scale) / 1000 / metersPerPixel) * ((layout.mapHeight * scale) / 1000 / metersPerPixel);
  let vectorBytes = 0;
  let vectorShare = 0;
  if (vectors && lng !== undefined && zoom >= vectors.minZoom) {
    const metersPerMm = scale / 1000 / Math.cos((lat * Math.PI) / 180);
    const width = layout.mapWidth * metersPerMm;
    const height = layout.mapHeight * metersPerMm;
    const left = mercatorX(lng) - width / 2;
    const top = mercatorY(lat) + height / 2;
    const size = (2 * halfWorld) / Math.pow(2, vectors.zoom);
    const lookup = vectorTileLookup(vectors);
    let cellArea = 0;
    let coverArea = 0;
    for (let ty = Math.floor((halfWorld - top) / size); ty <= Math.floor((halfWorld - top + height) / size); ty++)
      for (let tx = Math.floor((left + halfWorld) / size); tx <= Math.floor((left + width + halfWorld) / size); tx++) {
        const tile = lookup.get(`${tx}/${ty}`);
        if (!tile) continue;
        vectorBytes += tile[0] * 1024;
        const tileLeft = tx * size - halfWorld;
        const tileTop = halfWorld - ty * size;
        const overlapX = Math.min(tileLeft + size, left + width) - Math.max(tileLeft, left);
        const overlapY = Math.min(tileTop, top) - Math.max(tileTop - size, top - height);
        if (overlapX > 0 && overlapY > 0) {
          cellArea += (overlapX * overlapY * tile[1]) / 64;
          coverArea += (overlapX * overlapY * tile[2]) / 100;
        }
      }
    pixels *= Math.max(0, 1 - cellArea / (width * height));
    vectorShare = Math.min(1, coverArea / (width * height));
  }
  const bytesPerPixel = pdfBytesPerPixel[zoom] ?? (zoom < 14 ? pdfBytesPerPixel[14] : pdfBytesPerPixel[18]);
  return { megabytes: (pixels * bytesPerPixel + vectorBytes + 50 * 1024) / (1024 * 1024), vectorShare };
};

/** The average page of the pages in a grid around the middle (gridPages), see pageEstimate */
export const gridEstimate = (
  layout: IMapLayout,
  zoom: number,
  scale: number,
  lng: number,
  lat: number,
  cols: number,
  rows: number,
  overlapMm: number,
  vectors?: IMapVectorTiles
): IPageEstimate => {
  const pages = gridPages(layout, scale, lng, lat, cols, rows, overlapMm).map(page =>
    pageEstimate(layout, zoom, scale, latOf((page.top + page.bottom) / 2), lngOf((page.left + page.right) / 2), vectors)
  );
  return {
    megabytes: pages.reduce((sum, page) => sum + page.megabytes, 0) / pages.length,
    vectorShare: pages.reduce((sum, page) => sum + page.vectorShare, 0) / pages.length
  };
};

/** About how large one page of the PDF is (MB), see pageEstimate */
export const pageMegabytes = (
  layout: IMapLayout,
  zoom: number,
  scale: number,
  lat: number,
  lng?: number,
  vectors?: IMapVectorTiles
) => pageEstimate(layout, zoom, scale, lat, lng, vectors).megabytes;

/** "0,4", "3,4", "32": one decimal under 10 MB */
export const formatMegabytes = (megabytes: number, language: string) =>
  megabytes.toLocaleString(language.startsWith('sv') ? 'sv-SE' : 'en-GB', {
    maximumFractionDigits: megabytes < 10 ? 1 : 0,
    minimumFractionDigits: 0
  });

/** The zoom level the server uses, a lower level when it is still enough (cMAP_EXPORT_ENOUGH_DPI) */
export const effectiveZoom = (zoom: number, baseZoom: number, scale: number, lat: number, enoughDpi = 500) => {
  let z = zoom;
  while (z - 1 >= baseZoom && dpi(z - 1, scale, lat) >= enoughDpi) z--;
  return z;
};

export const findTileLayer = (layers: IAnyLayer[], id: string): IMapTileLayerProps | undefined => {
  for (const layer of layers) {
    if (layer.type === 'base-tile' && layer.id === id) return layer;
    if (layer.type === 'group') {
      const found = findTileLayer(layer.layers, id);
      if (found) return found;
    }
  }
  return undefined;
};

/** The layers of the club config that can be bought (and the server has), in the order of the club config */
export const exportLayers = (layers: IAnyLayer[], layerIds: string[], serverLayerIds?: string[]) =>
  layerIds
    .filter(id => !serverLayerIds || serverLayerIds.includes(id))
    .map(id => findTileLayer(layers, id))
    .filter((layer): layer is IMapTileLayerProps => !!layer);

export const findLayout = (layouts: IMapLayout[], paper: MapPaper, orientation: MapOrientation, frame?: string) =>
  layouts.find(
    layout =>
      layout.paper === paper &&
      layout.orientation === orientation &&
      (!frame || !layout.frame || layout.frame === frame)
  );

/** The name of the frame in the language (sv, en), else in Swedish, else its id */
export const frameName = (frames: IMapExportFrameProps[] | undefined, id: string, language: string) => {
  const name = frames?.find(frame => frame.id === id)?.name;
  return name?.[language.slice(0, 2)] ?? name?.sv ?? name?.en ?? id;
};

export interface IGridPage {
  index: number;
  col: number;
  row: number;
  /** Mercator, top > bottom */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The pages in a grid around the middle, overlapping with overlapMm on the paper, row by row from the upper left */
export const gridPages = (
  layout: Pick<IMapLayout, 'mapWidth' | 'mapHeight'>,
  scale: number,
  lng: number,
  lat: number,
  cols: number,
  rows: number,
  overlapMm: number
): IGridPage[] => {
  const metersPerMm = scale / 1000 / Math.cos((lat * Math.PI) / 180);
  const width = layout.mapWidth * metersPerMm;
  const height = layout.mapHeight * metersPerMm;
  const stepX = (layout.mapWidth - overlapMm) * metersPerMm;
  const stepY = (layout.mapHeight - overlapMm) * metersPerMm;
  const left = mercatorX(lng) - (width + (cols - 1) * stepX) / 2;
  const top = mercatorY(lat) + (height + (rows - 1) * stepY) / 2;
  const pages: IGridPage[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const pageLeft = left + col * stepX;
      const pageTop = top - row * stepY;
      pages.push({
        index: row * cols + col,
        col,
        row,
        left: pageLeft,
        top: pageTop,
        right: pageLeft + width,
        bottom: pageTop - height
      });
    }
  return pages;
};

/** Free on every paper in every quality, as mapExportDefaultPrices on the server */
export const mapExportDefaultPrices = (): IMapPrices => ({
  BASE: { A4: { available: true, base: 0, copy: 0 }, A3: { available: true, base: 0, copy: 0 } },
  GOOD: { A4: { available: true, base: 0, copy: 0 }, A3: { available: true, base: 0, copy: 0 } }
});

/** pages * (base + (copies - 1) * copy), the first copy is in the base price. Undefined when it isn't sold. */
export const mapPrice = (prices: IMapPrices, quality: MapQuality, paper: MapPaper, pages: number, copies: number) => {
  const price = prices[quality]?.[paper];
  if (!price?.available) return undefined;
  return Math.round(pages * (price.base + Math.max(0, copies - 1) * price.copy) * 100) / 100;
};

/** The cheapest price of the prices, to show "from 30 kr" */
export const lowestPrice = (prices: IMapPrices) => {
  const all = (Object.values(prices) as IMapPrices[MapQuality][])
    .flatMap(papers => Object.values(papers))
    .filter(price => price.available)
    .map(price => price.base);
  return all.length > 0 ? Math.min(...all) : undefined;
};

/** The cheapest price of a page with older maps, of the papers and qualities that are sold (the prices of the map) */
export const lowestOldPrice = (prices: IMapPrices, oldPrices: IMapPrices) => {
  const all = (Object.keys(prices) as MapQuality[]).flatMap(quality =>
    (Object.keys(prices[quality]) as MapPaper[])
      .filter(paper => prices[quality][paper].available && oldPrices[quality]?.[paper])
      .map(paper => oldPrices[quality][paper].base)
  );
  return all.length > 0 ? Math.min(...all) : undefined;
};

export const formatScale = (scale: number) => `1:${scale.toLocaleString('sv-SE').replace(/\s/g, ' ')}`;

/**
 * The scales a training package is sold in, largest number first: the scales of the OCAD courses (their layouts), and
 * the base scale of the package when a course has no layouts (XML/PNG, the base scale is chosen first) or no course is
 * there. The base scale is not forced on the OCAD courses.
 */
export const packageScales = (p: Pick<IMapPackage, 'scale' | 'courses'>) => {
  const scales = new Set(p.courses.flatMap(course => (course.layouts ?? []).map(layout => layout.scale)));
  if (p.courses.length === 0 || p.courses.some(course => !course.layouts?.length)) scales.add(p.scale);
  return [...scales].sort((a, b) => b - a);
};

/** "1:10 000, 1:7 500" */
export const formatScales = (scales: number[]) => scales.map(formatScale).join(', ');

/** "2008–2024", or "2019" when it is one year (as the copyright on the server) */
export const formatYears = (years: IMapYears | [number, number]) => {
  const [from, to] = Array.isArray(years) ? years : [years.from, years.to];
  return from === to ? String(from) : `${from}–${to}`;
};

/**
 * The translation key and values of "The maps are drawn between 1990 and 2026" (or in one year), with the name of the
 * map when the club sells more than one
 */
export const drawnYearsText = (
  years: IMapYears,
  map?: string
): [
  `mapExport.MapDrawn${'Year' | 'Years'}${'' | 'Layer'}`,
  { from: number; to: number; year: number; map?: string }
] => [
  `mapExport.MapDrawn${years.from === years.to ? 'Year' : 'Years'}${map ? 'Layer' : ''}`,
  { from: years.from, to: years.to, year: years.from, ...(map ? { map } : {}) }
];

/** A percent of the area: whole percent, but never 0 or 100 when it isn't exactly that ("<1", ">99") */
export const formatAreaPercent = (percent: number) => {
  if (percent > 0 && percent < 1) return '<1';
  if (percent < 100 && percent > 99) return '>99';
  return String(Math.round(percent));
};

export interface IPagePriceGroup {
  old: boolean;
  /** The pages (1-) */
  pages: number[];
  /** The price of each of them */
  amount: number;
}

/** The pages of an item grouped by the older maps or not and their price, the older first */
export const pagePriceGroups = (pageOld: boolean[], pageAmounts: number[]): IPagePriceGroup[] => {
  const groups: IPagePriceGroup[] = [];
  pageAmounts.forEach((amount, index) => {
    const old = !!pageOld[index];
    const group = groups.find(g => g.old === old && g.amount === amount);
    if (group) group.pages.push(index + 1);
    else groups.push({ old, pages: [index + 1], amount });
  });
  return groups.sort((a, b) => Number(b.old) - Number(a.old) || a.amount - b.amount);
};

/** The colour of an area of the year, from blue (the oldest) to red (the newest), with the opacity when it is given */
export const yearColor = (year: number, from: number, to: number, alpha?: number) => {
  const t = to > from ? Math.max(0, Math.min(1, (year - from) / (to - from))) : 1;
  const hue = Math.round(220 - 220 * t);
  return alpha === undefined ? `hsl(${hue}, 75%, 45%)` : `hsla(${hue}, 75%, 45%, ${alpha})`;
};

// ##########################################################
// # IOF XML 3.0 courses (OCAD, Purple Pen, Condes)          #
// ##########################################################

export interface IParsedCourse {
  name: string;
  /** Meters */
  length: number;
  climb: number;
  controls: ICourseControl[];
  /** Controls without a position (the map isn't georeferenced) */
  missingPositions: number;
}

export interface IParsedCourseData {
  scale?: number;
  courses: IParsedCourse[];
}

const childrenNamed = (element: Element, name: string) =>
  Array.from(element.children).filter(child => child.localName === name);
const childText = (element: Element, name: string) => childrenNamed(element, name)[0]?.textContent?.trim() ?? '';

const controlType = (type: string | null, index: number, count: number): CourseControlType => {
  switch ((type ?? '').toLowerCase()) {
    case 'start':
      return 'START';
    case 'finish':
      return 'FINISH';
    case 'crossingpoint':
      return 'CROSSING';
    case 'control':
      return 'CONTROL';
  }
  return index === 0 ? 'START' : index === count - 1 ? 'FINISH' : 'CONTROL';
};

/** The courses of an IOF XML 3.0 CourseData file, an error when it isn't one */
export const parseIofCourseData = (xml: string): IParsedCourseData => {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.getElementsByTagName('parsererror').length > 0) throw new Error('The file is not XML');
  const root = document.documentElement;
  if (root.localName !== 'CourseData') throw new Error('The file is not IOF XML 3.0 CourseData');
  const raceCourseData = childrenNamed(root, 'RaceCourseData')[0];
  if (!raceCourseData) throw new Error('The file has no RaceCourseData (IOF XML 3.0)');
  const positions = new Map<string, { lng: number; lat: number; type?: string }>();
  childrenNamed(raceCourseData, 'Control').forEach(control => {
    const id = childText(control, 'Id');
    const position = childrenNamed(control, 'Position')[0];
    const lng = Number(position?.getAttribute('lng'));
    const lat = Number(position?.getAttribute('lat'));
    if (id && position && Number.isFinite(lng) && Number.isFinite(lat))
      positions.set(id, { lng, lat, type: control.getAttribute('type') ?? undefined });
  });
  const scaleText = childText(childrenNamed(raceCourseData, 'Map')[0] ?? raceCourseData, 'Scale');
  const scale = Number(scaleText) > 0 ? Number(scaleText) : undefined;
  const courses = childrenNamed(raceCourseData, 'Course').map(course => {
    const courseControls = childrenNamed(course, 'CourseControl');
    let missingPositions = 0;
    const controls: ICourseControl[] = [];
    courseControls.forEach((courseControl, index) => {
      // A course control can have several controls (a choice), the first one is drawn
      const id = childText(courseControl, 'Control');
      const position = positions.get(id);
      if (!position) {
        missingPositions++;
        return;
      }
      controls.push({
        type: controlType(courseControl.getAttribute('type') ?? position.type ?? null, index, courseControls.length),
        code: id,
        lng: position.lng,
        lat: position.lat
      });
    });
    return {
      name: childText(course, 'Name'),
      length: Math.round(Number(childText(course, 'Length')) || 0),
      climb: Math.round(Number(childText(course, 'Climb')) || 0),
      controls,
      missingPositions
    };
  });
  return { scale, courses };
};

// ##########################################################
// # A georeferenced PNG (world file .pgw)                   #
// ##########################################################

/**
 * The upper left corner (mercator) and the pixel size of a world file (.pgw) in Google Mercator. The world file has
 * the center of the upper left pixel. An error when it is rotated, the pixels aren't square or not in Google Mercator.
 */
export const parseWorldFile = (text: string) => {
  const values = text
    .split(/\s+/)
    .filter(value => value !== '')
    .map(Number);
  if (values.length < 6 || values.some(value => !Number.isFinite(value)))
    throw new Error('The world file must have 6 numbers');
  const [a, d, b, e, c, f] = values;
  if (Math.abs(d) > 1e-9 || Math.abs(b) > 1e-9) throw new Error('The map can not be rotated');
  if (a <= 0 || e >= 0 || Math.abs(a + e) > a * 1e-6) throw new Error('The pixels must be square');
  if (Math.abs(c) > halfWorld || Math.abs(f) > halfWorld || a > 100)
    throw new Error('The world file is not in Google Mercator (EPSG:3857)');
  return { left: c - a / 2, top: f + a / 2, pixelSize: a };
};

/** The extent (lng/lat) of a georeferenced image */
export const imageExtent = (image: {
  left: number;
  top: number;
  pixelSize: number;
  width: number;
  height: number;
}) => ({
  xmin: lngOf(image.left),
  ymin: latOf(image.top - image.height * image.pixelSize),
  xmax: lngOf(image.left + image.width * image.pixelSize),
  ymax: latOf(image.top)
});

/** The first date of the training the printed maps can be ordered for (YYYY-MM-DD), the days from today */
export const printFirstDate = (days: number, today: Dayjs = dayjs()) =>
  today.startOf('day').add(Math.max(0, days), 'day').format('YYYY-MM-DD');

/** The last date (YYYY-MM-DD), a year from today as the server */
export const printLastDate = (today: Dayjs = dayjs()) => today.startOf('day').add(1, 'year').format('YYYY-MM-DD');

/** A phone number as the server accepts it, e.g. 070-123 45 67 or +46 70 123 45 67 */
export const validPrintPhone = (phone: string) => /^\+?[0-9][0-9 ()-]{5,}$/.test(phone.trim());

/** What is missing of the order of printed maps, as the server checks it (undefined = nothing) */
export const printInfoProblem = (
  info: IMapPrintInfo,
  days: number,
  today: Dayjs = dayjs()
): 'date' | 'early' | 'late' | 'name' | 'phone' | undefined => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(info.date)) return 'date';
  if (info.date < printFirstDate(days, today)) return 'early';
  if (info.date > printLastDate(today)) return 'late';
  if (!info.name.trim()) return 'name';
  if (!validPrintPhone(info.phone)) return 'phone';
  return undefined;
};
