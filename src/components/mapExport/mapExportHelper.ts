/** The calculations of the map export, the same as php/include/mapExport.php (the server decides, this draws) */

import { IAnyLayer, IMapExportFrameProps, IMapTileLayerProps } from '../../models/mobxClubModel';
import {
  CourseControlType,
  ICourseControl,
  IMapLayout,
  IMapPrices,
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

/** About how large one page of the PDF is (MB), the map of the layout at the zoom level and the scale, and the frame */
export const pageMegabytes = (layout: IMapLayout, zoom: number, scale: number, lat: number) => {
  const metersPerPixel = resolution(zoom) * Math.cos((lat * Math.PI) / 180);
  const pixels =
    ((layout.mapWidth * scale) / 1000 / metersPerPixel) * ((layout.mapHeight * scale) / 1000 / metersPerPixel);
  const bytesPerPixel = pdfBytesPerPixel[zoom] ?? (zoom < 14 ? pdfBytesPerPixel[14] : pdfBytesPerPixel[18]);
  return (pixels * bytesPerPixel + 50 * 1024) / (1024 * 1024);
};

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

export const formatScale = (scale: number) => `1:${scale.toLocaleString('sv-SE').replace(/\s/g, ' ')}`;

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
