/** Buy the map as a PDF, see php/mapExport/mapExport.php */

import { DifficultyTypes, difficultiesArray } from '../utils/resultConstants';
import { IExtentProps } from './mobxClubModel';

export type MapPaper = 'A4' | 'A3';
export type MapOrientation = 'PORTRAIT' | 'LANDSCAPE';
export type MapQuality = 'BASE' | 'GOOD';
/** The difficulties (colours) of the results */
export type CourseDifficulty = DifficultyTypes;
export type CourseSourceType = 'XML' | 'PNG';
export type CourseControlType = 'START' | 'CONTROL' | 'FINISH' | 'CROSSING';
/** ADMIN: taken by an administrator, nothing paid */
export type MapOrderStatus = 'UNPAID' | 'PAID' | 'FREE' | 'ADMIN';

export const mapPapers: MapPaper[] = ['A4', 'A3'];
export const mapOrientations: MapOrientation[] = ['PORTRAIT', 'LANDSCAPE'];
export const mapQualities: MapQuality[] = ['BASE', 'GOOD'];
export const courseDifficulties: CourseDifficulty[] = difficultiesArray;

export interface IMapPrice {
  /** Sold on this paper in this quality */
  available: boolean;
  /** The price of a page, the first copy included */
  base: number;
  /** The price of every copy after the first, per page */
  copy: number;
}

export type IMapPrices = Record<MapQuality, Record<MapPaper, IMapPrice>>;

/** The first and the last year the maps are drawn */
export interface IMapYears {
  from: number;
  to: number;
}

/** The years of the areas of a map (layer) */
export interface IMapLayerYears extends IMapYears {
  layerId: string;
  /** With a break year: how much of the area of the maps (0-100) is drawn after it, the newest where they overlap */
  newerPercent?: number | null;
}

/**
 * A page where less than newMinPercent of the whole page is drawn after the break year has these prices (what is sold
 * follows the prices of the map)
 */
export interface IMapOldPrices {
  breakYear: number;
  prices: IMapPrices;
  newMinPercent?: number;
}

/** A page is a newer map when at least this much (%) of the whole page is drawn after the break year */
export const mapExportNewMinPercent = 25;

/** An area of a map with the year it is drawn, the areas may overlap (the newest year counts) */
export interface IMapArea {
  areaId: number;
  layerId: string;
  name: string;
  year: number;
  /** [lng, lat] without the closing point */
  polygon: [number, number][];
}

/** The club in the copyright ('' = the title on the server), the break year (null = one price) and the older prices */
export interface IMapYearSettings {
  clubName: string;
  breakYear: number | null;
  oldPrices: IMapPrices;
}

export interface ICourseControl {
  type: CourseControlType;
  code: string;
  lng: number;
  lat: number;
}

export interface IMapCourse {
  courseId: number;
  packageId: number;
  name: string;
  difficulty: CourseDifficulty | '';
  sourceType: CourseSourceType;
  /** Meters, 0 when not known */
  length: number;
  climb: number;
  controls: ICourseControl[];
  /** The PNG in Google Mercator, the upper left corner and mercator meters per pixel */
  image: { left: number; top: number; pixelSize: number; width: number; height: number } | null;
  /** Lng/lat */
  extent: IExtentProps | null;
  sortOrder: number;
  /** A PNG that is still being uploaded is not complete */
  complete: boolean;
}

export interface IMapPackage {
  packageId: number;
  title: string;
  description: string;
  /** The map of the package (a layer id) */
  layerId: string;
  scale: number;
  /** The diameter of the control circle of the XML courses (mm) */
  circleMm: number;
  prices: IMapPrices;
  active: boolean;
  sortOrder: number;
  courses: IMapCourse[];
  /** The years of the maps under the courses (CONFIG, null when no area is there) */
  years?: IMapYears | null;
}

export interface IMapLayout {
  /** The id of the frame (missing from an older server) */
  frame?: string;
  paper: MapPaper;
  orientation: MapOrientation;
  pageWidth: number;
  pageHeight: number;
  /** The map on the page (mm), the frame decides */
  mapWidth: number;
  mapHeight: number;
}

export interface IMapExportConfigResponse {
  swishEnabled: boolean;
  isAdmin: boolean;
  /** At most this many pages across and down */
  maxCols: number;
  maxRows: number;
  overlapMm: number;
  maxCopies: number;
  scales: number[];
  defaultScale: number;
  extent: IExtentProps | null;
  /** The layers the server has the tiles of */
  layerIds: string[];
  /** The frames of the club (the ids sent with CONFIG) that the server has, the layouts are for each of them */
  frames?: string[];
  qualities: { quality: MapQuality; zoom: number }[];
  layouts: IMapLayout[];
  /** The map without a course */
  prices: IMapPrices;
  packages: IMapPackage[];
  /** The layers with an example of each zoom level (missing from an older server) */
  examples?: IMapQualityExample[];
  /** In the address of the examples, another when they are changed (the browser keeps them for a day) */
  exampleVersion?: string;
  /** Where the vector maps are, for the size of a page (missing from an older server) */
  vectors?: IMapVectorTiles[];
  /** OpenStreetMap can fill where the orienteering map isn't drawn (missing from an older server) */
  osm?: boolean;
  /** The years the maps of each layer are drawn, the layers with areas */
  mapYears?: IMapLayerYears[];
  /** The prices of the older maps, null = one price for all */
  oldPrices?: IMapOldPrices | null;
}

/**
 * The vector tiles of a layer in the zoom level, used instead of the PNG tiles from minZoom: [x, y, kB, the covered
 * cells 0-64 (8 x 8 cells, the PNG tiles 3 zoom levels down that the vector maps cover, they aren't in the PDF), the
 * covered percent 0-100]
 */
export interface IMapVectorTiles {
  layerId: string;
  zoom: number;
  minZoom: number;
  tiles: [number, number, number, number, number][];
}

/** The same piece of the map (meters x meters) in each zoom level from minZoom to maxZoom, EXAMPLE on the server */
export interface IMapQualityExample {
  layerId: string;
  meters: number;
  minZoom: number;
  maxZoom: number;
}

/** Portrait or landscape, AUTO (a course) is the one with the fewest pages */
export type MapOrientationChoice = MapOrientation | 'AUTO';

/**
 * One choice of the order: the map (where the pages are) or a course of a training package (the server places the
 * pages around the course), on a paper in a scale with a number of copies. Each item is a PDF of its own.
 */
export interface IMapOrderItemRequest {
  /** The map, the package has its own */
  layerId: string;
  packageId: number | null;
  courseId: number | null;
  paper: MapPaper;
  orientation: MapOrientationChoice;
  scale: number;
  /** The middle of the pages and the grid, only for the map (the server places a course) */
  lng?: number;
  lat?: number;
  cols?: number;
  rows?: number;
  copies: number;
  mapTitle: string;
  /** The id of the frame, the frame of the server when it is missing */
  frame?: string;
}

/** What is bought, the server checks it and calculates the price */
export interface IMapOrderRequest {
  /** The same for all items */
  quality: MapQuality;
  /** OpenStreetMap where the orienteering map isn't drawn, the same for all items */
  osm?: boolean;
  items: IMapOrderItemRequest[];
}

/** An item as the server has checked it */
export interface IMapQuoteItem {
  /** What is wrong, e.g. no map in the quality or too many pages, then the rest is missing */
  error: string | null;
  title?: string;
  orientation?: MapOrientation;
  cols?: number;
  rows?: number;
  lng?: number;
  lat?: number;
  zoom?: number;
  pages?: number;
  amount?: number;
  /** How much of each page has the map (0-1) */
  coverage?: number[];
  /** Each page: the first and the last year its maps are drawn (null = no area there) */
  pageYears?: ([number, number] | null)[];
  /** Each page: less than newMinPercent drawn after the break year, the price of the older maps */
  pageOld?: boolean[];
  /** Each page: how much of the whole page (0-100) is drawn after the break year (null = no break year or no area) */
  pageNewer?: (number | null)[] | null;
  /** Each page: its price with all copies */
  pageAmounts?: number[];
}

export interface IMapQuoteResponse {
  /** The items without errors */
  amount: number;
  items: IMapQuoteItem[];
}

export interface IMapPreviewItem {
  title: string;
  landscape: boolean;
  /** SVG of each page */
  pages: string[];
}

export interface IMapPreviewResponse {
  amount: number;
  items: IMapPreviewItem[];
  title: string;
  /** E.g. OpenStreetMap that couldn't be had (the reason, and that those parts are white) */
  warnings?: string[];
}

export interface IMapOrderItemStatus {
  title: string;
  paper: MapPaper;
  scale: number;
  pages: number;
  copies: number;
  amount: number;
  /** The PDF is made */
  ready: boolean;
}

/** A paid map of the person who is logged in (MY_ORDERS), bought with any of the logins of the person */
export interface IMyMapOrder {
  orderId: number;
  orderCode: string;
  token: string;
  title: string;
  pages: number;
  status: MapOrderStatus;
  creDate: string;
}

export interface IMyMapOrdersResponse {
  orders: IMyMapOrder[];
}

export interface IMapOrderStatus {
  orderId: number;
  /** The payment id that is shown, e.g. K123 */
  orderCode: string;
  token: string;
  title: string;
  pages: number;
  copies: number;
  amount: number;
  status: MapOrderStatus;
  paidDate: string | null;
  /** The reference of the payment at Swish */
  paymentReference: string | null;
  creDate: string;
  items: IMapOrderItemStatus[];
}

export interface IMapExportAdminResponse {
  prices: IMapPrices;
  layerIds: string[];
  packages: IMapPackage[];
  scales: number[];
  /** The table MAP_AREAS is in the database (missing from an older server) */
  areasTable?: boolean;
  areas?: IMapArea[];
  yearSettings?: IMapYearSettings;
  /** The club in the copyright when clubName is '' (cMAP_EXPORT_TITLE) */
  defaultClubName?: string;
}

export interface IMapAdminOrder {
  orderId: number;
  orderCode: string;
  token: string;
  packageId: number | null;
  courseId: number | null;
  title: string;
  pages: number;
  copies: number;
  amount: number;
  status: MapOrderStatus;
  paidAmount: number;
  paidDate: string | null;
  swishPaymentId: string | null;
  paymentReference: string | null;
  payerAlias: string | null;
  downloads: number;
  lastDownloadDate: string | null;
  creDate: string;
  /** Each a PDF */
  items: { title: string; pages: number }[];
}
