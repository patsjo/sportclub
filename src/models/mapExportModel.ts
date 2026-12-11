/** Buy the map as a PDF, see php/mapExport/mapExport.php */

import { DifficultyTypes, difficultiesArray } from '../utils/resultConstants';
import { IExtentProps } from './mobxClubModel';
import type { IRelayStructure, RelayMap } from '../components/mapExport/ocad/relay';

export type MapPaper = 'A4' | 'A3';
export type MapOrientation = 'PORTRAIT' | 'LANDSCAPE';
export type MapQuality = 'BASE' | 'GOOD';
/** The difficulties (colours) of the results */
export type CourseDifficulty = DifficultyTypes;
/** IOF XML, a georeferenced PNG, or an OCAD course drawn as SVG */
export type CourseSourceType = 'XML' | 'PNG' | 'SVG';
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

/**
 * How much a control description or an advertisement is moved (mm), made larger (times) and turned (degrees) in a frame
 * of the club, compared with where it is placed (without a frame)
 */
export interface IFrameShift {
  dx: number;
  dy: number;
  scale?: number;
  rotation?: number;
}

/**
 * The control description on a page: the upper left corner of its white edge (mm from the upper left corner of the map),
 * the height of a row (mm), the rows in each column (all in one column when missing, at most 4 columns) and how much it
 * is moved in each frame of the club (the id of the frame)
 */
export interface ICourseDescriptionPlace {
  x: number;
  y: number;
  rowMm: number;
  rowsPerColumn?: number;
  frames?: Record<string, IFrameShift>;
}

/**
 * An advertisement on a page: its middle (mm from the upper left corner of the map), width (mm, the height from the
 * picture), turned clockwise (degrees), and how much it is moved, larger and turned in each frame of the club
 */
export interface ICoursePageAd {
  adId: number;
  x: number;
  y: number;
  width: number;
  rotation: number;
  frames?: Record<string, IFrameShift>;
  /** Only on the page in this frame (dragged to the page shown in it), missing: in all frames */
  onlyFrame?: string;
  /** Removed from the page in these frames (shown in them), it stays in the others */
  hiddenFrames?: string[];
  /** In a shared template: moved, larger and turned for a course (course id, mm and degrees as in a frame) */
  courses?: Record<string, IFrameShift>;
  /** In a shared template: only on the page of this course (course id) */
  onlyCourse?: number;
  /** In a shared template: removed from the page of these courses (course ids) */
  hiddenCourses?: number[];
  /**
   * The outside of the logo of the picture (its convex hull, corners in parts of its width and height, y down), the
   * white under it follows it (adOutline.ts). Found from the picture in the browser and saved with the page. Missing:
   * the white is the whole picture.
   */
  outline?: number[][];
}

/** An advertisement picture in the library of the club (PNG or JPEG), its size in pixels */
export interface IMapAd {
  adId: number;
  title: string;
  /** The size in pixels, of an SVG its viewBox with the longer side 1000 */
  width: number;
  height: number;
  /** image/svg+xml, image/png or image/jpeg (missing from an older server) */
  mime?: string;
}

/** A page of a course: its middle in Google Mercator, the part of the course (map exchanges) on it */
export interface ICoursePrintPage {
  part: number;
  /** The page can be turned, else the orientation of the layout */
  orientation?: MapOrientation;
  x: number;
  y: number;
  /** Where the control description of the part is on the page, null when the page has none */
  description: ICourseDescriptionPlace | null;
  /** The advertisements on the page */
  ads?: ICoursePageAd[];
  /**
   * Holes in the frame, per frame id: polygons with the corners in mm from the upper left corner of the paper (what is
   * under the frame is seen there)
   */
  frameCuts?: Record<string, number[][][]>;
  /** In a shared template: the page moved for a course (course id => Mercator meters) */
  courseShifts?: Record<string, { dx: number; dy: number }>;
  /**
   * In a shared template: the control description of each course on the page (course id), null when the course has
   * none there (description is not used)
   */
  descriptions?: Record<string, ICourseDescriptionPlace | null>;
}

/**
 * A white area of a course, on all its pages in all scales: over the map, under the course. Its corners in Google
 * Mercator, moved in each frame of the club (Mercator meters).
 */
export interface ICourseWhiteArea {
  points: number[][];
  frames?: Record<string, IFrameShift>;
}

/**
 * The pages some OCAD courses of a package share (the same pages, advertisements, control description sizes, scales,
 * papers and white areas), with the changes of each course in the pages. Each course is saved with its own layouts
 * made from it.
 */
export interface ICourseLayoutTemplate {
  courseIds: number[];
  layouts: ICoursePrintLayout[];
  whiteAreas: ICourseWhiteArea[];
}

/** How a course is printed in a scale on a paper, the pages as the admin has placed them (OCAD courses) */
export interface ICoursePrintLayout {
  scale: number;
  paper: MapPaper;
  orientation: MapOrientation;
  pages: ICoursePrintPage[];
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
  /** The parts of the course, a new map after each map exchange (OCAD) */
  parts?: number;
  /** The scales and papers the course is sold in, with the pages (OCAD), empty when the server fits the pages */
  layouts?: ICoursePrintLayout[];
  /** White areas over the map on all pages (OCAD) */
  whiteAreas?: ICourseWhiteArea[];
  /** The template the course shares with other courses of the package (only for the admin) */
  layoutTemplate?: ICourseLayoutTemplate | null;
  /** A relay course (OCAD, forks and leg variations): the legs and the forks, the buyer chooses the teams and legs */
  relay?: IRelayStructure | null;
  sortOrder: number;
  /** A PNG that is still being uploaded is not complete */
  complete: boolean;
}

/** The group of a package in the shop, the heading it is shown under */
export type MapPackageGroup = 'TRAINING' | 'OLD_EVENT';
export const mapPackageGroups: MapPackageGroup[] = ['TRAINING', 'OLD_EVENT'];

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
  /** Training packages or older ranking events (missing from an older server = TRAINING) */
  group?: MapPackageGroup;
  courses: IMapCourse[];
  /** The years of the maps under the courses (CONFIG, null when no area is there) */
  years?: IMapYears | null;
  /** Printed by the club (null = not printed, missing from an older server), the email only for the administrator */
  print?: IMapPrintSettings | null;
}

export interface IMapLayout {
  /** The id of the frame (missing from an older server) */
  frame?: string;
  paper: MapPaper;
  orientation: MapOrientation;
  pageWidth: number;
  pageHeight: number;
  /** Where the map is on the page (mm from the upper left corner, missing from an older server) */
  mapX?: number;
  mapY?: number;
  /** The map on the page (mm), the frame decides */
  mapWidth: number;
  mapHeight: number;
  /**
   * What the control description of a course must not cover: the copyright and what the frame draws over the map,
   * rectangles (left, top, right, bottom) in mm from the upper left corner of the map (missing from an older server)
   */
  reserved?: [number, number, number, number][];
}

export interface IMapExportConfigResponse {
  swishEnabled: boolean;
  isAdmin: boolean;
  /** The map can be paid with an invoice (missing from an older server) */
  invoiceEnabled?: boolean;
  /** Somebody is logged in (a user, Google/Facebook or a guest), needed for an invoice */
  loggedIn?: boolean;
  /** The email address of the person who is logged in, '' when unknown */
  buyerEmail?: string;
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
  /** The map without a course printed by the club (null = not printed, missing from an older server) */
  print?: IMapPrintSettings | null;
  /** The running and ski tracks of the club that can be on the map (missing from an older server) */
  tracks?: IMapExportTrack[];
}

/** A running or ski track of the club (MAP_TRACKS) as the server draws it on the map */
export interface IMapExportTrack {
  trackId: string;
  name: string;
  trackCenter: string;
  /** The colour of its two lines (#rrggbb) */
  color: string;
  /** Its symbol, null when the server can't draw it */
  symbolSvg: string | null;
  /** The length on the ground (m) */
  length: number;
  /** The line (lng, lat) */
  path: [number, number][];
}

/** A page around the tracks, placed by the web: its middle (Google Mercator) and the place of the legend */
export interface IMapTrackPage {
  /** The pages of each track centre are a part */
  part: number;
  orientation: MapOrientation;
  x: number;
  y: number;
  legend: ICourseDescriptionPlace | null;
  /** The tracks drawn on the page (all chosen tracks when it is missing) */
  trackIds?: string[];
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
  /** A relay course: the number of maps (teams × legs) */
  copies: number;
  mapTitle: string;
  /** The id of the frame, the frame of the server when it is missing */
  frame?: string;
  /** A relay course: the map of each team on each leg (team, leg, variant code), one print each */
  relay?: { maps: RelayMap[] };
  /** The map with running or ski tracks: the tracks and the pages around them */
  trackIds?: string[];
  trackPages?: IMapTrackPage[];
}

/** What is bought, the server checks it and calculates the price */
export interface IMapOrderRequest {
  /** The same for all items */
  quality: MapQuality;
  /** OpenStreetMap where the orienteering map isn't drawn, the same for all items */
  osm?: boolean;
  /** Printed by the club (the copies are the runners), or a PDF of the buyer */
  delivery?: MapDelivery;
  items: IMapOrderItemRequest[];
}

/** A PDF the buyer prints, or maps printed by the club */
export type MapDelivery = 'PDF' | 'PRINT';

/**
 * The maps printed by the club: the price per runner (all the pages of the map or the course, null = not printed), the
 * days before the training it must be ordered and the responsible who gets a mail of each order (only for the
 * administrator, the buyers see a price and the days)
 */
export interface IMapPrintSettings {
  price: number | null;
  days: number;
  email?: string;
}

/** The order of printed maps: the date of the training, who fetches them and a message to the responsible */
export interface IMapPrintInfo {
  date: string;
  name: string;
  phone: string;
  message: string;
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
  /** Each page, a page of a course can be turned (missing from an older server) */
  pageLandscape?: boolean[];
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
  /** Paid with Swish or an invoice (missing from an older server) */
  paymentMethod?: MapPaymentMethod;
  /** An invoice: where it is sent, its due date (YYYY-MM-DD) and when it was sent */
  invoiceEmail?: string | null;
  invoiceDueDate?: string | null;
  invoiceSentDate?: string | null;
  /** Printed by the club (missing from an older server), the date of the training */
  delivery?: MapDelivery;
  printDate?: string | null;
  /** The PDFs can be downloaded (not by the buyer of printed maps, the responsible can with the link of the mail) */
  downloadable?: boolean;
  items: IMapOrderItemStatus[];
}

export type MapPaymentMethod = 'SWISH' | 'INVOICE';

/** A map ordered with an invoice, for the administrator (INVOICE_ORDERS) */
export interface IMapInvoiceOrder extends IMapAdminOrder {
  paymentMethod: MapPaymentMethod;
  invoiceEmail: string | null;
  invoiceDueDate: string | null;
  /** When the invoice was mailed, null when the browser of the buyer couldn't send it */
  invoiceSentDate: string | null;
  /** When the link to download the maps was mailed */
  linkSentDate: string | null;
  /** The name of the user or Google/Facebook account */
  buyerName: string;
  /** Printed by the club: how far it has come (missing from an older server), null when it isn't printed */
  printStatus?: MapPrintStatus | null;
}

/** A map printed by the club: ordered, paid, printed and delivered */
export const mapPrintStatuses = ['ORDERED', 'PAID', 'PRINTED', 'DELIVERED'] as const;
export type MapPrintStatus = (typeof mapPrintStatuses)[number];

/** A change of the status of a printed map (PRINT_HISTORY) */
export interface IMapPrintHistory {
  /** null: the order was made */
  oldStatus: MapPrintStatus | null;
  newStatus: MapPrintStatus;
  /** The name of the user, null: by itself (the buyer, or paid with Swish) */
  changedBy: string | null;
  date: string;
}

export interface IMapExportAdminResponse {
  /** The maps ordered with an invoice can be handled (missing from an older server) */
  invoiceOrders?: boolean;
  /** The map without a course printed by the club, null without the columns (missing from an older server) */
  print?: IMapPrintSettings | null;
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
  /** The map on the page in the frame of the club, where the pages of the OCAD courses are placed */
  layouts?: IMapLayout[];
  maxCols?: number;
  maxRows?: number;
  overlapMm?: number;
}

/** The parts of an OCAD course (COURSE_SVG), see IOcadCoursePart */
export interface IMapCourseSvg {
  origin: [number, number];
  parts: {
    extent: [number, number, number, number];
    svg: string;
    description: { svg: string; rows: number } | null;
  }[];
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
  /** Printed by the club (missing from an older server): the date, who fetches them and the message */
  delivery?: MapDelivery;
  printDate?: string | null;
  printName?: string | null;
  printPhone?: string | null;
  printMessage?: string | null;
  /** When the responsible got the mail of the order */
  printMailSentDate?: string | null;
  creDate: string;
  /** Each a PDF */
  items: { title: string; pages: number }[];
}
