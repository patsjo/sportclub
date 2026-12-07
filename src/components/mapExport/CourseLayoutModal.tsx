import {
  DeleteOutlined,
  EditOutlined,
  MinusOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  RotateRightOutlined,
  ScissorOutlined,
  ThunderboltOutlined,
  UndoOutlined
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Checkbox,
  InputNumber,
  Radio,
  Segmented,
  Space,
  Spin,
  Switch,
  Tag,
  Tooltip,
  Typography,
  message
} from 'antd';
import { ScrollBodyModal } from '../styled/ScrollBodyModal';
import { Collection, Feature, Map, MapBrowserEvent, View } from 'ol';
import { FeatureLike } from 'ol/Feature';
import { defaults as defaultControls } from 'ol/control';
import { Point, Polygon } from 'ol/geom';
import { Draw, Modify, Pointer as PointerInteraction, Translate } from 'ol/interaction';
import BaseLayer from 'ol/layer/Base';
import { Group as LayerGroup, Image as ImageLayer, Tile as TileLayer, Vector as VectorLayer } from 'ol/layer';
import { ImageStatic, OSM, XYZ } from 'ol/source';
import { getRenderPixel } from 'ol/render';
import RenderEvent from 'ol/render/Event';
import VectorSource from 'ol/source/Vector';
import { Fill, Icon, RegularShape, Stroke, Style, Text } from 'ol/style';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import {
  ICourseDescriptionPlace,
  ICoursePageAd,
  ICoursePrintLayout,
  ICourseWhiteArea,
  ICoursePrintPage,
  IFrameShift,
  IMapAd,
  IMapLayout,
  MapOrientation,
  mapOrientations,
  MapPaper,
  mapPapers
} from '../../models/mapExportModel';
import { IMapTileLayerProps } from '../../models/mobxClubModel';
import { errorText } from '../invoices/invoiceHelper';
import { adShapeMm, clippedPicture, pictureOutline, validOutline } from './adOutline';
import { formatScale } from './mapExportHelper';
import {
  AD_BORDER_MM,
  defaultAdWidth,
  adInFrame,
  adShownInFrame,
  autoCourseLayout,
  autoDescriptionPlace,
  courseImageUrl,
  CourseInk,
  whiteAreaInFrame,
  DEFAULT_ROW_MM,
  descriptionColumns,
  descriptionImageUrl,
  descriptionInFrame,
  descriptionOutlineMm,
  descriptionSizeMm,
  fittingRowMm,
  ILayoutOptions,
  IPrintPart,
  largestMapMm,
  MAX_DESCRIPTION_COLUMNS,
  MAX_ROW_MM,
  metersPerMm,
  MIN_ROW_MM
} from './ocad/courseLayout';
import {
  adShownForCourse,
  courseAd,
  courseLayoutsOfTemplate,
  courseLayoutView,
  missingDescriptions
} from './ocad/courseTemplate';

/**
 * The whole window but 12px around it, for a screen of at least 1024 x 768 (not for a phone): at least 1000 x 744. The
 * map takes the height the controls leave, at least 320px (else the body scrolls).
 */
const LayoutModal = styled(ScrollBodyModal)`
  &&&& .ant-modal-container {
    /* dvh is the visible height (vh includes the area behind the browser bars), vh is the fallback */
    height: calc(100vh - 24px);
    height: calc(100dvh - 24px);
    max-height: none;
    min-height: 744px;
  }
  &&&& .ant-modal-body {
    display: flex;
    flex-direction: column;
  }
`;

const LayoutColumn = styled.div`
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
`;

/** A help text shown when the pointer is over the question mark (it takes no room from the map) */
const HelpIcon = ({ text }: { text: string }) => (
  <Tooltip title={text} styles={{ root: { maxWidth: 480 } }}>
    <QuestionCircleOutlined aria-label={text} style={{ color: 'rgba(0, 0, 0, 0.45)', cursor: 'help' }} />
  </Tooltip>
);

const MapDiv = styled.div`
  flex: 1 1 auto;
  width: 100%;
  min-height: 320px;
  border: 1px solid #d9d9d9;
  border-radius: 6px;
  overflow: hidden;
`;

const pageColor = '#1f4fcf';

/** An advertisement of the library, dragged to a page */
const AdThumb = styled.img`
  height: 40px;
  max-width: 120px;
  object-fit: contain;
  border: 1px solid #d9d9d9;
  border-radius: 4px;
  background: #ffffff;
  cursor: grab;
`;

const noAdImage = () => '';

/** The rectangle of a page (the map on it) in Google Mercator */
const pageRect = (page: ICoursePrintPage, scale: number, frame: IMapLayout) => {
  const mpm = metersPerMm(scale, page.y);
  const left = page.x - (frame.mapWidth * mpm) / 2;
  const top = page.y + (frame.mapHeight * mpm) / 2;
  return { left, top, right: left + frame.mapWidth * mpm, bottom: top - frame.mapHeight * mpm, mpm };
};

const rectPolygon = (left: number, top: number, right: number, bottom: number) =>
  new Polygon([
    [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
      [left, top]
    ]
  ]);

/**
 * The control description placed inside the map of a page (without a frame): its row height fits, inside the map.
 * Larger or smaller than before (another row height or rows per column): the corner of the anchor stays.
 */
const basePlace = (
  place: ICourseDescriptionPlace,
  rows: number,
  frame: IMapLayout,
  before?: ICourseDescriptionPlace
): ICourseDescriptionPlace => {
  let moved = place;
  if (before) {
    const old = descriptionInFrame(before, rows, frame);
    const rowMm = fittingRowMm(place.rowMm, rows, frame, place.rowsPerColumn);
    const { width, height } = descriptionSizeMm(rows, rowMm, place.rowsPerColumn);
    moved = {
      ...place,
      rowMm,
      x: old.anchor[1] === 'r' ? old.baseX + old.width - width : old.baseX,
      y: old.anchor[0] === 'b' ? old.baseY + old.height - height : old.baseY
    };
  }
  const { baseX, baseY, rowMm } = descriptionInFrame(moved, rows, frame);
  return { ...moved, x: baseX, y: baseY, rowMm };
};

/**
 * The layouts of the course in the scales as well as possible, one paper for each scale: the paper given, the other
 * one when the course doesn't fit on it
 */
export const autoLayouts = async (
  parts: IPrintPart[],
  origin: [number, number],
  scales: number[],
  frameLayouts: IMapLayout[],
  options: ILayoutOptions,
  ink = new CourseInk(parts, origin, largestMapMm(frameLayouts)),
  paper: MapPaper = 'A4'
) => {
  const layouts: ICoursePrintLayout[] = [];
  for (const scale of scales)
    for (const p of [paper, ...mapPapers.filter(other => other !== paper)]) {
      const layout = await autoCourseLayout(parts, ink, scale, p, frameLayouts, options);
      if (layout) {
        layouts.push(layout);
        break;
      }
    }
  return layouts;
};

/** The paper of each scale: the first layout of the scale (an older course can have both papers) */
const firstPapers = (layouts: ICoursePrintLayout[]) =>
  layouts.reduce<Record<number, MapPaper>>(
    (papers, layout) => (papers[layout.scale] ? papers : { ...papers, [layout.scale]: layout.paper }),
    {}
  );

/** The map on the page of each orientation of the paper */
type FrameOf = (page: ICoursePrintPage) => IMapLayout | undefined;

/** A frame of the club that the pages can be shown in */
export interface ICourseViewFrame {
  id: string;
  label: string;
  /** The map on the page for each paper and orientation in the frame */
  layouts: IMapLayout[];
}

/** An advertisement on a page: the page and the advertisement on it */
interface IAdRef {
  page: number;
  ad: number;
}

/** The chosen advertisement, changed with its handles in the map */
interface IAdEdit {
  ref: IAdRef;
  /** Its middle (mercator) */
  center: number[];
  /** Its width (mm) and rotation (degrees clockwise) in the shown frame */
  width: number;
  rotation: number;
  /** Its height / width, and meters of the map per mm of the paper */
  ratio: number;
  mpm: number;
  /**
   * The picture, the outline and the handles at another width, rotation and middle while a handle is dragged, with a
   * label
   */
  show: (width: number, rotation: number, label?: string, center?: number[]) => void;
}

/** The corners in the order of turnedCorners, -1 left or up on the paper, 1 right or down */
const CORNER_SIGNS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1]
];

/** The width of the advertisement and its new middle when a corner is dragged and the opposite corner stays */
const draggedCorner = (edit: IAdEdit, corner: number, [px, py]: number[]) => {
  const [sx, sy] = CORNER_SIGNS[corner];
  const a = (edit.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  // Mm on the paper as meters of the map
  const toMap = (x: number, y: number) => [(x * cos - y * sin) * edit.mpm, -(x * sin + y * cos) * edit.mpm];
  // With the white edge
  const outer = (width: number) => [width + 2 * AD_BORDER_MM, width * edit.ratio + 2 * AD_BORDER_MM];
  const [w, h] = outer(edit.width);
  const [ox, oy] = toMap((-sx * w) / 2, (-sy * h) / 2);
  const opposite = [edit.center[0] + ox, edit.center[1] + oy];
  // The pointer from the opposite corner, in mm along the edges of the advertisement
  const u = (px - opposite[0]) / edit.mpm;
  const v = -(py - opposite[1]) / edit.mpm;
  const x = sx * (u * cos + v * sin);
  const y = sy * (-u * sin + v * cos);
  // The width that puts the corner nearest the pointer, with the same ratio
  const fitted = (x - 2 * AD_BORDER_MM + edit.ratio * (y - 2 * AD_BORDER_MM)) / (1 + edit.ratio * edit.ratio);
  const width = Math.min(MAX_AD_WIDTH_MM, Math.max(MIN_AD_WIDTH_MM, Math.round(fitted * 10) / 10));
  const [w2, h2] = outer(width);
  const [mx, my] = toMap((sx * w2) / 2, (sy * h2) / 2);
  return { width, center: [opposite[0] + mx, opposite[1] + my] };
};

/** The corners of a turned rectangle around its middle (mercator): clockwise on the paper, the y of the map is up */
const turnedCorners = (cx: number, cy: number, widthMm: number, heightMm: number, rotation: number, mpm: number) => {
  const a = (rotation * Math.PI) / 180;
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1]
  ].map(([sx, sy]) => {
    const x = (sx * widthMm) / 2;
    const y = (sy * heightMm) / 2;
    return [cx + (x * Math.cos(a) - y * Math.sin(a)) * mpm, cy - (x * Math.sin(a) + y * Math.cos(a)) * mpm];
  });
};

/** Points on the paper (mm from a middle, x right, y down) turned rotation degrees around it (mercator), closed */
const turnedPoints = (cx: number, cy: number, points: number[][], rotation: number, mpm: number) => {
  const a = (rotation * Math.PI) / 180;
  return [...points, points[0]].map(([x, y]) => [
    cx + (x * Math.cos(a) - y * Math.sin(a)) * mpm,
    cy - (x * Math.sin(a) + y * Math.cos(a)) * mpm
  ]);
};

/** A direction on the paper (x right, y down) of a picture turned rotation degrees, on the screen (y up), length 1 */
const screenDirection = (x: number, y: number, rotation: number) => {
  const a = (rotation * Math.PI) / 180;
  const length = Math.hypot(x, y);
  return [(x * Math.cos(a) - y * Math.sin(a)) / length, -(x * Math.sin(a) + y * Math.cos(a)) / length];
};

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const ROTATE_ICON = svgUrl(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">' +
    '<circle cx="12" cy="12" r="10.5" fill="#ffffff" stroke="#fa8c16" stroke-width="2"/>' +
    '<path d="M16.2 8.4A5.5 5.5 0 1 0 17.4 13" fill="none" stroke="#fa8c16" stroke-width="2" stroke-linecap="round"/>' +
    '<path d="M17.2 5.6v3.6h-3.6" fill="none" stroke="#fa8c16" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round"/></svg>'
);
const DELETE_ICON = svgUrl(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">' +
    '<circle cx="12" cy="12" r="10.5" fill="#ff4d4f" stroke="#ffffff" stroke-width="1.5"/>' +
    '<path d="M7.5 8.5h9M10.2 8.5V7h3.6v1.5M8.8 8.5l.7 8.5h5l.7-8.5M11 11v4M13 11v4" fill="none" stroke="#ffffff" ' +
    'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
);
/** The round handle and the remove icon of the chosen advertisement, pixels outside its edge */
const HANDLE_OFFSET = 24;
const MIN_AD_WIDTH_MM = 5;
const MAX_AD_WIDTH_MM = 400;
/** The other pages of the part, behind the chosen one */
const BACK_OPACITY = 0.45;

/**
 * Drawn only outside the polygons (in the prerender of a layer, restored in its postrender), clipped again in the
 * same render it is outside all of them
 */
const clipAway = (event: RenderEvent, map: Map, polygons: Polygon[]) => {
  if (polygons.length === 0) return;
  const context = event.context as CanvasRenderingContext2D;
  context.beginPath();
  context.rect(0, 0, context.canvas.width, context.canvas.height);
  polygons.forEach(polygon => {
    polygon.getCoordinates()[0].forEach((coordinate, i) => {
      // getRenderPixel takes a CSS pixel, not a map coordinate
      const [px, py] = getRenderPixel(event, map.getPixelFromCoordinate(coordinate));
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    });
    context.closePath();
  });
  context.clip('evenodd');
};

/** A white area (over the map, under the advertisements and the frame) or a hole in the frame (in a frame) */
type ShapeKind = 'white' | 'cut';

/** A white area of the course (page -1) or a hole in the frame on a page */
interface IShapeRef {
  page: number;
  kind: ShapeKind;
  index: number;
}

interface ICourseLayoutMapProps {
  tileLayer?: IMapTileLayerProps;
  origin: [number, number];
  part: IPrintPart;
  partIndex: number;
  layout: ICoursePrintLayout;
  /** The map on the page in the frame it is shown in */
  frameOf: FrameOf;
  /** The frame the pages are shown in (its moves of the descriptions and advertisements), none = as they are placed */
  frameId?: string;
  /** The white areas of the course (on all pages) */
  whiteAreas: ICourseWhiteArea[];
  /** The picture of the frame of a page, when shown in a frame */
  frameImageUrl?: (page: ICoursePrintPage, pageIndex: number, frame: IMapLayout) => string;
  ads: IMapAd[];
  adImageUrl: (adId: number) => string;
  /** The outside of the logo of each picture found when the dialog was opened (null: nothing seen), see adOutline.ts */
  outlines: Record<number, number[][] | null>;
  /** A shared template: the course shown (its advertisements), null all courses; undefined: one course */
  courseId?: number | null;
  /** All courses of a shared template are shown: the parts of the other courses, drawn too */
  otherParts?: { origin: [number, number]; part: IPrintPart }[];
  selected: number | null;
  selectedAd: IAdRef | null;
  /** A page is chosen, null: nothing (a click beside the pages) */
  onSelect: (pageIndex: number | null) => void;
  onSelectAd: (ref: IAdRef) => void;
  onMovePage: (pageIndex: number, x: number, y: number) => void;
  /** The upper left corner of the control description of the page (mercator) */
  onMoveDescription: (pageIndex: number, left: number, top: number) => void;
  /** The middle of the advertisement (mercator) */
  onMoveAd: (ref: IAdRef, x: number, y: number) => void;
  /** The width (mm) or the rotation (degrees) of the advertisement is changed with its handles, null: unchanged */
  onSizeAd: (ref: IAdRef, width: number | null, rotation: number | null) => void;
  onRemoveAd: (ref: IAdRef) => void;
  /** An advertisement of the library is dropped on the map (mercator) */
  onDropAd: (adId: number, x: number, y: number) => void;
  /** A white area or a hole in the frame is drawn: a click per corner, a double-click on the last one */
  drawing: ShapeKind | null;
  selectedShape: IShapeRef | null;
  onSelectShape: (ref: IShapeRef) => void;
  /** A white area or a hole in the frame is drawn, its corners (mercator) */
  onDrawShape: (kind: ShapeKind, corners: number[][]) => void;
  /** The corners of a white area or a hole are changed (mercator): moved as a whole, or a corner */
  onChangeShape: (ref: IShapeRef, corners: number[][], moved: boolean) => void;
}

const AD_MIME = 'application/x-map-ad';
/**
 * The advertisement dragged from the list (one drag at a time): the map knows it without the types of the drag, Chrome
 * on Windows may give other types for a dragged picture
 */
let draggedAdId: number | null = null;

/**
 * The pages of a part of the course over the map with their control descriptions and advertisements. Without a frame
 * all can be dragged, in a frame the descriptions and advertisements (moved in that frame only).
 */
const CourseLayoutMap = ({
  tileLayer,
  origin,
  part,
  partIndex,
  layout,
  frameOf,
  frameId,
  whiteAreas,
  frameImageUrl,
  ads,
  adImageUrl,
  outlines,
  courseId,
  otherParts,
  selected,
  selectedAd,
  onSelect,
  onSelectAd,
  onMovePage,
  onMoveDescription,
  onMoveAd,
  onSizeAd,
  onRemoveAd,
  onDropAd,
  drawing,
  selectedShape,
  onSelectShape,
  onDrawShape,
  onChangeShape
}: ICourseLayoutMapProps) => {
  const mapRef = useRef<HTMLDivElement>(null);
  const handlers = useRef({
    onSelect,
    onSelectAd,
    onMovePage,
    onMoveDescription,
    onMoveAd,
    onSizeAd,
    onRemoveAd,
    onDropAd,
    onSelectShape,
    onDrawShape,
    onChangeShape
  });
  useEffect(() => {
    handlers.current = {
      onSelect,
      onSelectAd,
      onMovePage,
      onMoveDescription,
      onMoveAd,
      onSizeAd,
      onRemoveAd,
      onDropAd,
      onSelectShape,
      onDrawShape,
      onChangeShape
    };
  }, [
    onSelect,
    onSelectAd,
    onMovePage,
    onMoveDescription,
    onMoveAd,
    onSizeAd,
    onRemoveAd,
    onDropAd,
    onSelectShape,
    onDrawShape,
    onChangeShape
  ]);
  const pageSource = useMemo(() => new VectorSource<Feature<Polygon>>(), []);
  const topSource = useMemo(() => new VectorSource<Feature<Polygon>>(), []);
  const adSource = useMemo(() => new VectorSource<Feature<Polygon>>(), []);
  const whiteSource = useMemo(() => new VectorSource<Feature<Polygon>>(), []);
  const pageLayer = useMemo(() => new VectorLayer({ source: pageSource }), [pageSource]);
  // The control descriptions, and the outlines of the advertisements that are dragged
  const topLayer = useMemo(() => new VectorLayer({ source: topSource }), [topSource]);
  // The advertisements over the map and under the frame, as they are printed
  const adLayer = useMemo(() => new VectorLayer({ source: adSource }), [adSource]);
  // The white areas of the course, over the map and under the course
  const whiteLayer = useMemo(() => new VectorLayer({ source: whiteSource }), [whiteSource]);
  // The handles of the chosen advertisement, on top of all
  const handleSource = useMemo(() => new VectorSource<Feature<Point>>(), []);
  const handleLayer = useMemo(() => new VectorLayer({ source: handleSource }), [handleSource]);
  // The other pages of the part when a page is chosen: their advertisements, frames and control descriptions faded
  // behind it (not where its paper is)
  const backAdSource = useMemo(() => new VectorSource<Feature<Polygon>>(), []);
  const backTopSource = useMemo(() => new VectorSource<Feature<Polygon>>(), []);
  const backAdLayer = useMemo(() => new VectorLayer({ source: backAdSource }), [backAdSource]);
  const backTopLayer = useMemo(() => new VectorLayer({ source: backTopSource }), [backTopSource]);
  const backGroup = useMemo(() => new LayerGroup(), []);
  /** The paper of the chosen page, nothing behind it is seen there */
  const frontPaper = useRef<Polygon | null>(null);
  const adEdit = useRef<IAdEdit | null>(null);
  const courseLayer = useMemo(() => new ImageLayer(), []);
  // The other courses of a shared template
  const otherCourseGroup = useMemo(() => new LayerGroup(), []);
  const frameGroup = useMemo(() => new LayerGroup(), []);
  const tiles = useMemo(() => new TileLayer(), []);
  const fittedKey = useRef('');

  // The pictures of the advertisements clipped to the outside of their logos, as in the PDF (the white around the logo
  // of a PNG or JPEG is not drawn over the map): the picture itself until it is made, or when it can't be
  const [clippedAds, setClippedAds] = useState<Record<number, { key: string; canvas: HTMLCanvasElement }>>({});
  const clipsMade = useRef(new Set<string>());
  useEffect(() => {
    ads.forEach(ad => {
      const outline = outlines[ad.adId];
      if (!validOutline(outline)) return;
      const src = adImageUrl(ad.adId);
      const key = `${src}|${JSON.stringify(outline)}`;
      if (clipsMade.current.has(key)) return;
      clipsMade.current.add(key);
      clippedPicture(src, outline, ad.width, ad.height)
        .then(canvas => setClippedAds(old => ({ ...old, [ad.adId]: { key, canvas } })))
        .catch(() => undefined);
    });
  }, [adImageUrl, ads, outlines]);

  const map = useMemo(
    () =>
      new Map({
        controls: defaultControls({ zoom: true, rotate: false, attribution: false }),
        layers: [
          new TileLayer({ source: new OSM() }),
          tiles,
          whiteLayer,
          courseLayer,
          otherCourseGroup,
          backGroup,
          adLayer,
          frameGroup,
          pageLayer,
          topLayer,
          handleLayer
        ],
        view: new View({ center: [0, 0], zoom: 2, maxZoom: 20 })
      }),
    [adLayer, backGroup, courseLayer, frameGroup, handleLayer, otherCourseGroup, pageLayer, tiles, topLayer, whiteLayer]
  );

  // What is behind the chosen page is faded and not seen through its paper (the opacity of the layer would draw it on
  // a canvas of its own, not clipped)
  useEffect(() => {
    const layers = [backAdLayer, backTopLayer];
    const before = (event: unknown) => {
      const context = (event as RenderEvent).context as CanvasRenderingContext2D;
      context.save();
      if (frontPaper.current) clipAway(event as RenderEvent, map, [frontPaper.current]);
      context.globalAlpha = BACK_OPACITY;
    };
    const after = (event: unknown) => ((event as RenderEvent).context as CanvasRenderingContext2D).restore();
    layers.forEach(layer => {
      layer.on('prerender', before);
      layer.on('postrender', after);
    });
    return () =>
      layers.forEach(layer => {
        layer.un('prerender', before);
        layer.un('postrender', after);
      });
  }, [backAdLayer, backTopLayer, map]);

  useEffect(() => {
    tiles.setSource(tileLayer ? new XYZ({ url: tileLayer.urlTemplate }) : null);
    tiles.setMaxZoom((tileLayer?.maxZoomLevel ?? 17) + 1);
  }, [tileLayer, tiles]);

  useEffect(() => {
    map.setTarget(mapRef.current ?? undefined);
    return () => map.setTarget(undefined);
  }, [map]);

  // What is chosen: only that is dragged, else the map is panned
  const chosen = useRef({ selected, selectedAd, selectedShape });
  useEffect(() => {
    chosen.current = { selected, selectedAd, selectedShape };
  }, [selected, selectedAd, selectedShape]);

  // A page, a control description or an advertisement is chosen by a click on it, and then dragged (the pages not in a
  // frame). The control description is dragged when its page is chosen.
  const pagesMove = !frameId;
  useEffect(() => {
    // While a white area or a hole is drawn the clicks are its corners
    if (drawing) return;
    const translate = new Translate({
      layers: pagesMove ? [topLayer, pageLayer] : [topLayer],
      hitTolerance: 2,
      filter: feature => {
        const { selected: page, selectedAd: ad, selectedShape: shape } = chosen.current;
        const kind = feature.get('kind');
        const pageIndex = feature.get('pageIndex');
        if (kind === 'ad') return !!ad && ad.page === pageIndex && ad.ad === feature.get('adIndex');
        if (kind === 'white' || kind === 'cut')
          return (
            !!shape &&
            shape.kind === kind &&
            shape.index === feature.get('shapeIndex') &&
            (kind === 'white' || shape.page === pageIndex)
          );
        return !ad && !shape && page === pageIndex;
      }
    });
    const choose = (feature: { get: (key: string) => unknown } | undefined) => {
      const index = feature?.get('pageIndex');
      if (typeof index !== 'number') return;
      const ad = feature?.get('adIndex');
      const kind = feature?.get('kind');
      if (typeof ad === 'number') handlers.current.onSelectAd({ page: index, ad });
      else if (kind === 'white' || kind === 'cut')
        handlers.current.onSelectShape({ page: index, kind, index: feature?.get('shapeIndex') as number });
      else handlers.current.onSelect(index);
    };
    translate.on('translatestart', event => choose(event.features.item(0)));
    translate.on('translateend', event => {
      const feature = event.features.item(0);
      const extent = feature?.getGeometry()?.getExtent();
      if (!feature || !extent) return;
      const [left, bottom, right, top] = extent;
      const kind = feature.get('kind');
      if (kind === 'white' || kind === 'cut')
        handlers.current.onChangeShape(
          { page: feature.get('pageIndex'), kind, index: feature.get('shapeIndex') },
          (feature.getGeometry() as Polygon).getCoordinates()[0].slice(0, -1),
          true
        );
      else if (kind === 'description') handlers.current.onMoveDescription(feature.get('pageIndex'), left, top);
      else if (kind === 'ad')
        handlers.current.onMoveAd(
          { page: feature.get('pageIndex'), ad: feature.get('adIndex') },
          (left + right) / 2,
          (bottom + top) / 2
        );
      else handlers.current.onMovePage(feature.get('pageIndex'), (left + right) / 2, (bottom + top) / 2);
    });
    map.addInteraction(translate);

    // The handles of the chosen advertisement (before the dragging of it and the panning of the map): a corner makes it
    // larger or smaller with the same ratio (the opposite corner stays), the round one turns it, the red one removes it
    const handleAt = (pixel: number[]) =>
      map.forEachFeatureAtPixel(pixel, f => f, { layerFilter: l => l === handleLayer, hitTolerance: 4 });
    let drag: {
      kind: string;
      corner: number;
      edit: IAdEdit;
      start: number[];
      /** From the pointer to the grabbed corner */
      offset: number[];
      width: number;
      rotation: number;
      center: number[];
    } | null = null;
    // Clockwise from up, around the middle of the advertisement
    const angleOf = (edit: IAdEdit, [x, y]: number[]) => Math.atan2(x - edit.center[0], y - edit.center[1]);
    const handles = new PointerInteraction({
      handleDownEvent: event => {
        const edit = adEdit.current;
        const handle = handleAt(event.pixel);
        const kind = handle?.get('handle');
        if (!edit || typeof kind !== 'string') return false;
        const corner = handle?.get('corner');
        const at = (handle?.getGeometry() as Point | undefined)?.getCoordinates() ?? event.coordinate;
        drag = {
          kind,
          corner: typeof corner === 'number' ? corner : 0,
          edit,
          start: event.coordinate,
          offset: [at[0] - event.coordinate[0], at[1] - event.coordinate[1]],
          width: edit.width,
          rotation: edit.rotation,
          center: edit.center
        };
        return true;
      },
      handleDragEvent: event => {
        if (!drag) return;
        const { edit, start } = drag;
        if (drag.kind === 'scale') {
          // Where the corner is moved (it may be grabbed a little beside it)
          const { width, center } = draggedCorner(edit, drag.corner, [
            event.coordinate[0] + drag.offset[0],
            event.coordinate[1] + drag.offset[1]
          ]);
          drag.width = width;
          drag.center = center;
          edit.show(width, edit.rotation, `${width.toLocaleString()} mm`, center);
        } else if (drag.kind === 'rotate') {
          const turned = edit.rotation + ((angleOf(edit, event.coordinate) - angleOf(edit, start)) * 180) / Math.PI;
          // Whole degrees, 15 at a time with shift, -180 to 180
          const step = (event.originalEvent as PointerEvent).shiftKey ? 15 : 1;
          const rotation = Math.round(turned / step) * step;
          drag.rotation = ((((rotation + 180) % 360) + 360) % 360) - 180;
          edit.show(edit.width, drag.rotation, `${drag.rotation}°`);
        }
      },
      handleUpEvent: event => {
        const ended = drag;
        drag = null;
        if (!ended) return false;
        const { kind, edit } = ended;
        if (kind === 'delete') {
          if (handleAt(event.pixel)?.get('handle') === 'delete') handlers.current.onRemoveAd(edit.ref);
        } else if (kind === 'scale' && ended.width !== edit.width) {
          handlers.current.onSizeAd(edit.ref, ended.width, null);
          handlers.current.onMoveAd(edit.ref, ended.center[0], ended.center[1]);
        } else if (kind === 'rotate' && ended.rotation !== edit.rotation)
          handlers.current.onSizeAd(edit.ref, null, ended.rotation);
        else edit.show(edit.width, edit.rotation);
        return false;
      },
      handleMoveEvent: event => {
        const target = map.getTargetElement();
        const cursor = handleAt(event.pixel)?.get('cursor');
        if (target) target.style.cursor = typeof cursor === 'string' ? cursor : '';
      }
    });
    map.addInteraction(handles);
    // A click beside everything chooses nothing, so nothing is dragged by mistake
    const onClick = (event: MapBrowserEvent) => {
      // A click on a handle keeps the advertisement chosen
      if (handleAt(event.pixel)) return;
      // The chosen page, what is on it and the white areas before the pages behind it, what is behind it not where its
      // paper is (it is not seen there), then the pages behind it (the top one first)
      const inFront = frontPaper.current?.intersectsCoordinate(event.coordinate) ?? false;
      const front: FeatureLike[] = [];
      const behind: FeatureLike[] = [];
      map.forEachFeatureAtPixel(
        event.pixel,
        (f, layer) => {
          if (layer === backTopLayer) {
            if (!inFront) behind.push(f);
          } else if (layer === topLayer || f.get('pageIndex') === chosen.current.selected) front.push(f);
          else behind.push(f);
        },
        { layerFilter: l => l === pageLayer || l === topLayer || l === backTopLayer }
      );
      // On a page behind: what is on it before the page
      const feature = front[0] ?? behind.find(f => f.get('kind') !== undefined) ?? behind[0];
      if (feature) choose(feature);
      else handlers.current.onSelect(null);
    };
    map.on('singleclick', onClick);
    return () => {
      map.removeInteraction(translate);
      map.removeInteraction(handles);
      map.un('singleclick', onClick);
      const target = map.getTargetElement();
      if (target) target.style.cursor = '';
    };
  }, [backTopLayer, drawing, handleLayer, map, pageLayer, pagesMove, topLayer]);

  // A white area or a hole in the frame: a click per corner, a double-click on the last one
  useEffect(() => {
    if (!drawing) return;
    const draw = new Draw({ type: 'Polygon', source: new VectorSource() });
    draw.on('drawend', event => {
      const corners = (event.feature.getGeometry() as Polygon).getCoordinates()[0].slice(0, -1);
      if (corners.length >= 3) handlers.current.onDrawShape(drawing, corners);
    });
    map.addInteraction(draw);
    return () => {
      map.removeInteraction(draw);
    };
  }, [drawing, map]);

  // The course of the part, with some of the map around it (and the other courses of a template)
  useEffect(() => {
    const source = (course: IPrintPart, courseOrigin: [number, number]) => {
      const [l, b, r, t] = course.extent;
      const pad = Math.max(r - l, t - b) * 0.25;
      const extent: [number, number, number, number] = [l - pad, b - pad, r + pad, t + pad];
      return new ImageStatic({ url: courseImageUrl(course.svg, courseOrigin, extent, 3000), imageExtent: extent });
    };
    courseLayer.setSource(source(part, origin));
    otherCourseGroup.setLayers(
      new Collection((otherParts ?? []).map(other => new ImageLayer({ source: source(other.part, other.origin) })))
    );
  }, [courseLayer, origin, otherCourseGroup, otherParts, part]);

  // The pages of the part with their frames, control descriptions and advertisements
  useEffect(() => {
    pageSource.clear();
    topSource.clear();
    adSource.clear();
    backAdSource.clear();
    backTopSource.clear();
    whiteSource.clear();
    handleSource.clear();
    adEdit.current = null;
    frontPaper.current = null;
    // The corners of the chosen white area or hole are dragged
    let modified: Feature<Polygon> | null = null;
    const shapeStyle = (kind: ShapeKind, chosen: boolean) =>
      new Style({
        stroke: new Stroke({
          color: kind === 'cut' ? '#cf1322' : '#08979c',
          width: chosen ? 3 : 1.5,
          lineDash: [6, 4]
        }),
        fill: new Fill({ color: 'rgba(255, 255, 255, 0.01)' })
      });
    // The outline on top, dragged (a white area has no page)
    const addShape = (kind: ShapeKind, pageIndex: number, shapeIndex: number, polygon: Polygon, behind = false) => {
      const chosen =
        selectedShape?.kind === kind &&
        selectedShape.index === shapeIndex &&
        (kind === 'white' || selectedShape.page === pageIndex);
      const outline = new Feature(polygon);
      outline.set('kind', kind);
      outline.set('pageIndex', pageIndex);
      outline.set('shapeIndex', shapeIndex);
      outline.setStyle(shapeStyle(kind, chosen));
      (behind ? backTopSource : topSource).addFeature(outline);
      if (chosen) modified = outline;
    };
    // The white areas of the course (in the frame shown): the white under the course and the outline on top, the same
    // polygon so it follows
    whiteAreas.forEach((area, shapeIndex) => {
      const points = whiteAreaInFrame(area, frameId);
      const polygon = new Polygon([[...points, points[0]]]);
      const white = new Feature(polygon);
      white.setStyle(new Style({ fill: new Fill({ color: '#ffffff' }) }));
      whiteSource.addFeature(white);
      addShape('white', -1, shapeIndex, polygon);
    });
    const frames: ImageLayer<ImageStatic>[] = [];
    const backFrames: ImageLayer<ImageStatic>[] = [];
    const numbered = layout.pages.map((page, index) => ({ page, index })).filter(({ page }) => page.part === partIndex);
    // With a page chosen the other pages are behind it
    const anyChosen = numbered.some(({ index }) => index === selected);
    numbered.forEach(({ page, index }, n) => {
      // In a frame the map on the page has its size, around the same middle (as the server prints it)
      const frame = frameOf(page);
      if (!frame) return;
      const rect = pageRect(page, layout.scale, frame);
      const isSelected = index === selected;
      const behind = anyChosen && !isSelected;
      // The upper left corner of the paper
      const paperLeft = rect.left - (frame.mapX ?? 0) * rect.mpm;
      const paperTop = rect.top + (frame.mapY ?? 0) * rect.mpm;
      const paperRight = paperLeft + frame.pageWidth * rect.mpm;
      const paperBottom = paperTop - frame.pageHeight * rect.mpm;
      if (isSelected)
        frontPaper.current = frameImageUrl
          ? rectPolygon(paperLeft, paperTop, paperRight, paperBottom)
          : rectPolygon(rect.left, rect.top, rect.right, rect.bottom);
      // The holes in the frame shown (in paper mm)
      const cuts = (frameId ? page.frameCuts?.[frameId] : undefined) ?? [];
      const cutPolygons = cuts.map(
        points =>
          new Polygon([[...points, points[0]].map(([x, y]) => [paperLeft + x * rect.mpm, paperTop - y * rect.mpm])])
      );
      cutPolygons.forEach((polygon, shapeIndex) => addShape('cut', index, shapeIndex, polygon, behind));
      if (frameImageUrl) {
        // The paper with the frame, transparent where the map is
        const image = new ImageLayer({
          source: new ImageStatic({
            url: frameImageUrl(page, index, frame),
            imageExtent: [paperLeft, paperBottom, paperRight, paperTop]
          }),
          opacity: isSelected ? 1 : behind ? BACK_OPACITY : 0.7
        });
        if (cutPolygons.length > 0 || behind) {
          // Without the holes (they follow when they are dragged), behind the chosen page not where its paper is
          image.on('prerender', event => {
            ((event as RenderEvent).context as CanvasRenderingContext2D).save();
            clipAway(event as RenderEvent, map, cutPolygons);
            if (behind && frontPaper.current) clipAway(event as RenderEvent, map, [frontPaper.current]);
          });
          image.on('postrender', event => ((event as RenderEvent).context as CanvasRenderingContext2D).restore());
        }
        (behind ? backFrames : frames).push(image);
      }
      const feature = new Feature(rectPolygon(rect.left, rect.top, rect.right, rect.bottom));
      feature.set('pageIndex', index);
      feature.setStyle(
        new Style({
          stroke: new Stroke({
            color: pageColor,
            width: isSelected ? 4 : 2,
            lineDash: isSelected ? undefined : [8, 6]
          }),
          fill: new Fill({ color: isSelected ? 'rgba(88, 130, 228, 0.12)' : 'rgba(88, 130, 228, 0.04)' }),
          text: new Text({
            text: String(n + 1),
            font: 'bold 20px sans-serif',
            fill: new Fill({ color: pageColor }),
            stroke: new Stroke({ color: '#ffffff', width: 3 })
          })
        })
      );
      pageSource.addFeature(feature);

      // A picture (an icon) in the middle of a polygon, optionally on white (mm from the middle, not turned)
      const iconStyle =
        (src: string | HTMLCanvasElement, pixelWidth: number, widthMm: number, rotation: number, white?: number[][]) =>
        (f: FeatureLike, resolution: number) => {
          const extent = f.getGeometry()!.getExtent();
          const [mx, my] = [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2];
          return [
            ...(white
              ? [
                  new Style({
                    geometry: new Polygon([turnedPoints(mx, my, white, rotation, rect.mpm)]),
                    fill: new Fill({ color: '#ffffff' })
                  })
                ]
              : []),
            new Style({
              geometry: new Point([mx, my]),
              image: new Icon({
                ...(typeof src === 'string' ? { src } : { img: src }),
                rotation: (rotation * Math.PI) / 180,
                scale: (widthMm * rect.mpm) / resolution / pixelWidth
              })
            })
          ];
        };
      // The outline of what is dragged
      const outlineStyle = (chosen: boolean) =>
        new Style({
          stroke: new Stroke({ color: chosen ? '#fa8c16' : 'rgba(250, 140, 22, 0.6)', width: chosen ? 3 : 1.5 }),
          fill: new Fill({ color: 'rgba(255, 255, 255, 0.01)' })
        });
      // A picture over a polygon, the polygon is dragged
      const pictureStyle =
        (src: string, pixelWidth: number, widthMm: number, rotation: number, chosen: boolean) =>
        (f: FeatureLike, resolution: number) => [
          ...iconStyle(src, pixelWidth, widthMm, rotation)(f, resolution),
          outlineStyle(chosen)
        ];

      if (page.description && part.description) {
        const rows = part.description.rows;
        const place = descriptionInFrame(page.description, rows, frame, frameId);
        const left = rect.left + place.x * rect.mpm;
        const top = rect.top - place.y * rect.mpm;
        // The outline of its white (a shorter last column leaves the map under it)
        const description = new Feature(
          new Polygon([
            descriptionOutlineMm(rows, place.rowMm, page.description.rowsPerColumn, place.anchor).map(([x, y]) => [
              left + x * rect.mpm,
              top - y * rect.mpm
            ])
          ])
        );
        description.set('kind', 'description');
        description.set('pageIndex', index);
        const pixelsPerMm = 8;
        description.setStyle(
          pictureStyle(
            descriptionImageUrl(
              part.description,
              place.rowMm,
              page.description.rowsPerColumn,
              pixelsPerMm,
              place.anchor
            ),
            Math.round(place.width * pixelsPerMm),
            place.width,
            0,
            isSelected && !selectedAd
          )
        );
        (behind ? backTopSource : topSource).addFeature(description);
      }

      (page.ads ?? []).forEach((pageAd, adIndex) => {
        const ad = ads.find(a => a.adId === pageAd.adId);
        // Not the ones removed in the shown frame or course, or of another frame or course
        if (!ad || !adShownInFrame(pageAd, frameId)) return;
        if (courseId !== undefined && !adShownForCourse(pageAd, courseId)) return;
        const place = adInFrame(pageAd, ad.height / ad.width, frame, frameId);
        const cx = rect.left + place.x * rect.mpm;
        const cy = rect.top - place.y * rect.mpm;
        const ratio = place.height / place.width;
        // The turned rectangle with the white edge
        const corners = (width: number, rotation: number, [x, y]: number[] = [cx, cy]) =>
          turnedCorners(x, y, width + 2 * AD_BORDER_MM, width * ratio + 2 * AD_BORDER_MM, rotation, rect.mpm);
        // The white under it follows the outside of the logo
        // (found from the picture, else as it was saved)
        const outline = outlines[ad.adId] !== undefined ? outlines[ad.adId] : pageAd.outline;
        const white = (width: number) => adShapeMm(outline, width, width * ratio);
        // The picture under the frame and the outline on top (it is dragged), the same polygon so it follows
        const polygon = new Polygon([corners(place.width, place.rotation)]);
        const picture = new Feature(polygon);
        // Clipped to the logo when it is made (of this picture and outline)
        const clipped = clippedAds[ad.adId];
        const url = adImageUrl(ad.adId);
        const src = clipped?.key === `${url}|${JSON.stringify(outlines[ad.adId])}` ? clipped.canvas : url;
        const pixelWidth = typeof src === 'string' ? ad.width : src.width;
        picture.setStyle(iconStyle(src, pixelWidth, place.width, place.rotation, white(place.width)));
        (behind ? backAdSource : adSource).addFeature(picture);
        const chosenAd = selectedAd?.page === index && selectedAd.ad === adIndex;
        const feature = new Feature(polygon);
        feature.set('kind', 'ad');
        feature.set('pageIndex', index);
        feature.set('adIndex', adIndex);
        feature.setStyle(outlineStyle(chosenAd));
        (behind ? backTopSource : topSource).addFeature(feature);
        if (!chosenAd || drawing) return;

        // The handles, only of the chosen advertisement
        const handle = (kind: string) => {
          const f = new Feature(new Point([cx, cy]));
          f.set('handle', kind);
          handleSource.addFeature(f);
          return f;
        };
        const cornerHandles = [0, 1, 2, 3].map(corner => {
          const f = handle('scale');
          f.set('corner', corner);
          return f;
        });
        const rotateHandle = handle('rotate');
        rotateHandle.set('cursor', 'grab');
        const removeHandle = handle('delete');
        removeHandle.set('cursor', 'pointer');
        const label = new Feature(new Point([cx, cy]));
        handleSource.addFeature(label);
        const show = (width: number, rotation: number, text?: string, center = [cx, cy]) => {
          const points = corners(width, rotation, center);
          label.getGeometry()!.setCoordinates(center);
          polygon.setCoordinates([points]);
          picture.setStyle(iconStyle(src, pixelWidth, width, rotation, white(width)));
          cornerHandles.forEach((f, i) => {
            f.getGeometry()!.setCoordinates(points[i]);
            // The arrows of the cursor along the diagonal through the corner
            const [dx, dy] = screenDirection(i === 0 || i === 3 ? -1 : 1, i < 2 ? -1 : 1, rotation);
            f.set('cursor', dx * dy > 0 ? 'nesw-resize' : 'nwse-resize');
            f.setStyle(
              new Style({
                image: new RegularShape({
                  points: 4,
                  radius: 7,
                  angle: Math.PI / 4,
                  rotation: (rotation * Math.PI) / 180,
                  fill: new Fill({ color: '#ffffff' }),
                  stroke: new Stroke({ color: '#fa8c16', width: 2 })
                })
              })
            );
          });
          // Above the middle of the upper edge
          const [ux, uy] = screenDirection(0, -1, rotation);
          rotateHandle
            .getGeometry()!
            .setCoordinates([(points[0][0] + points[1][0]) / 2, (points[0][1] + points[1][1]) / 2]);
          rotateHandle.setStyle(
            new Style({ image: new Icon({ src: ROTATE_ICON, displacement: [ux * HANDLE_OFFSET, uy * HANDLE_OFFSET] }) })
          );
          // Outside the upper right corner
          const [rx, ry] = screenDirection(1, -1, rotation);
          removeHandle.getGeometry()!.setCoordinates(points[1]);
          removeHandle.setStyle(
            new Style({ image: new Icon({ src: DELETE_ICON, displacement: [rx * HANDLE_OFFSET, ry * HANDLE_OFFSET] }) })
          );
          // The width or the rotation while a handle is dragged
          label.setStyle(
            text
              ? new Style({
                  text: new Text({
                    text,
                    font: 'bold 14px sans-serif',
                    fill: new Fill({ color: '#000000' }),
                    backgroundFill: new Fill({ color: 'rgba(255, 255, 255, 0.85)' }),
                    padding: [2, 4, 2, 4]
                  })
                })
              : []
          );
        };
        show(place.width, place.rotation);
        adEdit.current = {
          ref: { page: index, ad: adIndex },
          center: [cx, cy],
          width: place.width,
          ratio,
          mpm: rect.mpm,
          rotation: place.rotation,
          show
        };
      });
    });
    frameGroup.setLayers(new Collection(frames));
    backGroup.setLayers(new Collection<BaseLayer>([backAdLayer, ...backFrames, backTopLayer]));
    let modify: Modify | null = null;
    const chosen = modified as Feature<Polygon> | null;
    if (chosen && !drawing) {
      modify = new Modify({ features: new Collection([chosen]) });
      modify.on('modifyend', () =>
        handlers.current.onChangeShape(
          { page: chosen.get('pageIndex'), kind: chosen.get('kind'), index: chosen.get('shapeIndex') },
          chosen.getGeometry()!.getCoordinates()[0].slice(0, -1),
          false
        )
      );
      map.addInteraction(modify);
    }
    // Zoomed to the pages when the part, the scale or the paper is another
    const key = `${partIndex}:${layout.scale}:${layout.paper}`;
    const extent = pageSource.getExtent();
    if (fittedKey.current !== key && extent && Number.isFinite(extent[0])) {
      map.getView().fit(extent, { padding: [24, 24, 24, 24], maxZoom: 18 });
      fittedKey.current = key;
    }
    return () => {
      if (modify) map.removeInteraction(modify);
    };
  }, [
    adImageUrl,
    adSource,
    ads,
    backAdLayer,
    backAdSource,
    backGroup,
    backTopLayer,
    backTopSource,
    clippedAds,
    courseId,
    outlines,
    drawing,
    frameGroup,
    frameId,
    frameImageUrl,
    frameOf,
    handleSource,
    layout,
    map,
    pageSource,
    part,
    partIndex,
    selected,
    selectedAd,
    selectedShape,
    topSource,
    whiteAreas,
    whiteSource
  ]);

  return (
    <MapDiv
      ref={mapRef}
      onDragEnter={event => {
        if (draggedAdId !== null) event.preventDefault();
      }}
      onDragOver={event => {
        if (draggedAdId !== null || event.dataTransfer.types.includes(AD_MIME)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={event => {
        const adId = draggedAdId ?? parseInt(event.dataTransfer.getData(AD_MIME), 10);
        draggedAdId = null;
        if (!adId) return;
        event.preventDefault();
        const [x, y] = map.getEventCoordinate(event.nativeEvent);
        handlers.current.onDropAd(adId, x, y);
      }}
    />
  );
};

/** A course of the modal: the one opened, or one of the courses of a shared template */
export interface ICourseLayoutCourse {
  courseId: number;
  name: string;
  /** The parts of the course, loaded when the modal is opened */
  load: () => Promise<{ origin: [number, number]; parts: IPrintPart[] }>;
}

/** A course as it is loaded */
interface ICourseData {
  origin: [number, number];
  parts: IPrintPart[];
  ink: CourseInk;
}

interface ICourseLayoutModalProps {
  title: string;
  /** The course, or the courses that share a template (initial is the template, with the changes of each course) */
  courses: ICourseLayoutCourse[];
  /** The control descriptions are placed for the course when it is loaded (the layouts are copied from another course) */
  placeDescriptions?: boolean;
  /** The scales the admin can choose */
  scales: number[];
  /** The scale of the training package, chosen when the course has no layout */
  defaultScale: number;
  initial: ICoursePrintLayout[];
  /** The white areas of the course, on all pages in all scales */
  initialWhiteAreas?: ICourseWhiteArea[];
  frameLayouts: IMapLayout[];
  /** The frames of the club the pages can be shown in (the first one is where they are placed) */
  viewFrames?: ICourseViewFrame[];
  /** The picture of the frame of a page with the name of the course (the server draws it) */
  frameImageUrl?: (
    frameId: string,
    values: { paper: MapPaper; orientation: MapOrientation; scale: number; page: number; pages: number },
    courseName: string
  ) => string;
  /** The advertisements of the library, dragged to the pages */
  ads?: IMapAd[];
  adImageUrl?: (adId: number) => string;
  /** The advertisements on the other courses of the package (the width of a dropped advertisement from them) */
  packageAds?: Pick<ICoursePageAd, 'adId' | 'width'>[];
  options: ILayoutOptions;
  tileLayer?: IMapTileLayerProps;
  /** A shared template: the layouts of the template and the layouts made from it for each course (course id) */
  onSave: (
    layouts: ICoursePrintLayout[],
    whiteAreas: ICourseWhiteArea[],
    courseLayouts?: Record<number, ICoursePrintLayout[]>
  ) => Promise<void>;
  onClose: () => void;
}

/**
 * How an OCAD course is printed: the scales it is sold in, and for each scale and paper the pages (dragged, added,
 * removed, each turned to portrait or landscape) and the control description of each page (dragged, larger or
 * smaller, 6 mm rows from the start, removed from a page). The pages and the places of the control descriptions are
 * chosen as well as possible from the start, with the control description on every page.
 */
const CourseLayoutModal = ({
  title,
  courses,
  placeDescriptions: placeOnLoad = false,
  scales,
  defaultScale,
  initial,
  initialWhiteAreas = [],
  frameLayouts,
  viewFrames = [],
  frameImageUrl,
  ads = [],
  adImageUrl,
  packageAds = [],
  options,
  tileLayer,
  onSave,
  onClose
}: ICourseLayoutModalProps) => {
  const { t } = useTranslation();
  const [messageApi, contextHolder] = message.useMessage();
  // A shared template: all its courses are loaded, each with its own control descriptions
  const group = courses.length > 1;
  const [datas, setDatas] = useState<Record<number, ICourseData>>();
  // The course of a template that is shown and changed, null: all courses (the template itself)
  const [viewCourseId, setViewCourseId] = useState<number | null>(null);
  // The course whose parts and control descriptions are shown: the chosen one, else the first one
  const refCourse = courses.find(c => c.courseId === viewCourseId) ?? courses[0];
  const data = datas?.[refCourse.courseId];
  const [layouts, setLayouts] = useState<ICoursePrintLayout[]>(initial);
  const [whiteAreas, setWhiteAreas] = useState<ICourseWhiteArea[]>(initialWhiteAreas);
  const [wantedScale, setWantedScale] = useState(initial[0]?.scale ?? defaultScale);
  // The paper of each scale, the pages are placed for it (the layout of the other paper is kept until it is saved, to
  // go back to it)
  const [papers, setPapers] = useState<Record<number, MapPaper>>(() => firstPapers(initial));
  const [partIndex, setPartIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  // The outside of the logo of each picture (null: nothing seen), found from the picture when the dialog is opened: the
  // white under it follows it, and it is saved with the advertisements on the pages (the server draws it so)
  const [outlines, setOutlines] = useState<Record<number, number[][] | null>>({});
  const [outlineFailures, setOutlineFailures] = useState<{ title: string; error: string }[]>([]);
  const outlinesTried = useRef(new Set<number>());
  useEffect(() => {
    if (!adImageUrl) return;
    ads
      .filter(ad => !outlinesTried.current.has(ad.adId))
      .forEach(ad => {
        outlinesTried.current.add(ad.adId);
        // Not the copy of an img in the cache (loaded without CORS)
        fetch(adImageUrl(ad.adId), { cache: 'no-store' })
          .then(response => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.blob();
          })
          .then(blob => pictureOutline(blob, ad))
          .then(outline => setOutlines(old => ({ ...old, [ad.adId]: outline })))
          .catch(e => setOutlineFailures(old => [...old, { title: ad.title, error: errorText(e) }]));
      });
  }, [adImageUrl, ads]);
  /** The layouts with the outline of the logo of each advertisement */
  const withOutlines = (list: ICoursePrintLayout[]) =>
    list.map(l => ({
      ...l,
      pages: l.pages.map(page =>
        page.ads
          ? {
              ...page,
              ads: page.ads.map(ad => {
                const outline = outlines[ad.adId];
                if (outline === undefined) return ad;
                const found = { ...ad, outline: outline ?? undefined };
                if (!outline) delete found.outline;
                return found;
              })
            }
          : page
      )
    }));
  const [error, setError] = useState<string>();
  // The frame the pages are shown in, '' without a frame (as they are placed)
  const [viewFrameId, setViewFrameId] = useState('');
  // The chosen advertisement (a page is chosen too)
  const [selectedAd, setSelectedAd] = useState<{ page: number; ad: number } | null>(null);
  // The chosen white area or hole in the frame (the page of a hole is chosen too), and what is drawn
  const [selectedShape, setSelectedShape] = useState<IShapeRef | null>(null);
  const [drawing, setDrawing] = useState<ShapeKind | null>(null);

  // The control description of the course on the page of a layout where it covers the least of the course, as large as
  // the description given (its columns when it is of the same course, its moves in the frames kept)
  const placeFor = async (
    course: ICourseData,
    layout: ICoursePrintLayout,
    page: ICoursePrintPage,
    orientation: MapOrientation,
    old: ICourseDescriptionPlace | null | undefined,
    sameCourse: boolean
  ) => {
    const coursePart = course.parts[page.part];
    const frame = frameLayouts.find(f => f.paper === layout.paper && f.orientation === orientation);
    if (!coursePart?.description || !frame) return null;
    const place = await autoDescriptionPlace(
      coursePart,
      page.part,
      course.ink,
      layout.scale,
      page,
      frame,
      old?.rowMm ?? DEFAULT_ROW_MM,
      sameCourse ? old?.rowsPerColumn : undefined
    );
    return place && sameCourse && old?.frames ? { ...place, frames: old.frames } : place;
  };

  // The parts of the courses, and the pages as well as possible when the course has none. The control descriptions of
  // the courses that came to a template, or of layouts copied from another course.
  useEffect(() => {
    let cancelled = false;
    Promise.all(courses.map(course => course.load()))
      .then(async loaded => {
        const all: Record<number, ICourseData> = {};
        courses.forEach((course, index) => {
          const { origin, parts } = loaded[index];
          all[course.courseId] = { origin, parts, ink: new CourseInk(parts, origin, largestMapMm(frameLayouts)) };
        });
        if (cancelled) return;
        setDatas(all);
        const first = all[courses[0].courseId];
        if (initial.length === 0) {
          setBusy(true);
          const auto = await autoLayouts(first.parts, first.origin, [defaultScale], frameLayouts, options, first.ink);
          if (!cancelled) setLayouts(auto);
        } else if (group || placeOnLoad) {
          setBusy(true);
          const placed = await Promise.all(
            initial.map(async layout => {
              const orientation = (page: ICoursePrintPage) => page.orientation ?? layout.orientation;
              let pages = layout.pages;
              if (!group) {
                pages = await Promise.all(
                  pages.map(async page => ({
                    ...page,
                    description: page.description
                      ? await placeFor(first, layout, page, orientation(page), page.description, false)
                      : null
                  }))
                );
              } else
                for (const course of courses) {
                  const view = courseLayoutView(layout, course.courseId);
                  for (const { page, index } of missingDescriptions({ ...layout, pages }, course.courseId)) {
                    const old = Object.values(page.descriptions ?? {}).find(d => d);
                    const description = await placeFor(
                      all[course.courseId],
                      layout,
                      view.pages[index],
                      orientation(page),
                      old,
                      false
                    );
                    pages = pages.map((p, i) =>
                      i === index ? { ...p, descriptions: { ...p.descriptions, [course.courseId]: description } } : p
                    );
                  }
                }
              return { ...layout, pages };
            })
          );
          if (!cancelled) setLayouts(placed);
        }
      })
      .catch(e => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
    // Loaded once when the modal is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosenScales = [...new Set(layouts.map(layout => layout.scale))].sort((a, b) => b - a);
  const paperOf = (s: number) => papers[s] ?? layouts.find(l => l.scale === s)?.paper ?? 'A4';
  // The chosen scale and its paper, one of the layouts
  const wanted = layouts.find(l => l.scale === wantedScale && l.paper === paperOf(wantedScale));
  const fallback = wanted ?? layouts.find(l => l.scale === wantedScale) ?? layouts[0];
  const scale = fallback?.scale ?? wantedScale;
  const paper = fallback?.paper ?? paperOf(wantedScale);
  // The layouts that are saved: the one of the paper of each scale
  const savedLayouts = layouts.filter(l => l.paper === paperOf(l.scale));
  // Another page is chosen in another scale, paper or part
  const unselect = () => {
    setSelected(null);
    setSelectedAd(null);
    setSelectedShape(null);
    setDrawing(null);
  };
  const setScale = (value: number) => {
    setWantedScale(value);
    unselect();
  };
  const choosePart = (value: number) => {
    setPartIndex(value);
    unselect();
  };
  const layoutIndex = layouts.findIndex(layout => layout.scale === scale && layout.paper === paper);
  // A shared template: the layout as it is for the course shown (moved pages, its control descriptions and
  // advertisements), the template itself for all courses
  const templateLayout = layoutIndex >= 0 ? layouts[layoutIndex] : undefined;
  const layout = useMemo(
    () => (templateLayout && group ? courseLayoutView(templateLayout, viewCourseId) : templateLayout),
    [group, templateLayout, viewCourseId]
  );
  // The control descriptions that are changed: of the course shown, of all courses of a template (none is shown then)
  const descriptionCourseIds = group && viewCourseId === null ? courses.map(c => c.courseId) : [refCourse.courseId];
  // The layout with the control descriptions of the course (the first one of a template for all courses)
  const descriptionLayout = useMemo(
    () => (templateLayout && group ? courseLayoutView(templateLayout, refCourse.courseId) : templateLayout),
    [group, refCourse.courseId, templateLayout]
  );
  // The other courses of a template, drawn when all are shown
  const otherParts = useMemo(
    () =>
      group && viewCourseId === null && datas
        ? courses.slice(1).flatMap(course => {
            const other = datas[course.courseId];
            const otherPart = other?.parts[partIndex];
            return otherPart ? [{ origin: other.origin, part: otherPart }] : [];
          })
        : undefined,
    [courses, datas, group, partIndex, viewCourseId]
  );
  // A course changed only for itself (not in a frame)
  const courseChange = group && viewCourseId !== null;
  // The control description of a page: of the course in a template, else of the page
  const descriptionOfPage = (page: ICoursePrintPage, courseId: number) =>
    group ? (page.descriptions?.[courseId] ?? null) : page.description;
  const withDescription = (page: ICoursePrintPage, courseId: number, description: ICourseDescriptionPlace | null) =>
    group ? { ...page, descriptions: { ...page.descriptions, [courseId]: description } } : { ...page, description };
  const orientationOf = (page: ICoursePrintPage): MapOrientation =>
    page.orientation ?? layout?.orientation ?? 'PORTRAIT';
  // The orientation of all pages, or both
  const pageOrientations = new Set(layout?.pages.map(orientationOf) ?? []);
  const pageOrientation: MapOrientation | 'MIXED' = pageOrientations.size === 1 ? [...pageOrientations][0] : 'MIXED';
  const frameOf = (page: ICoursePrintPage, orientation = orientationOf(page)) =>
    frameLayouts.find(f => f.paper === paper && f.orientation === orientation);
  const part = data?.parts[partIndex];
  const viewFrame = frameImageUrl ? viewFrames.find(frame => frame.id === viewFrameId) : undefined;
  // The map on the page in the frame it is shown in (as placed without a frame)
  const shownFrameOf = (page: ICoursePrintPage) =>
    viewFrame ? viewFrame.layouts.find(f => f.paper === paper && f.orientation === orientationOf(page)) : frameOf(page);
  const pageFrameImageUrl =
    viewFrame && frameImageUrl && layout
      ? (_page: ICoursePrintPage, pageIndex: number, frame: IMapLayout) =>
          frameImageUrl(
            viewFrame.id,
            {
              paper: frame.paper,
              orientation: frame.orientation,
              scale: layout.scale,
              page: pageIndex,
              pages: layout.pages.length
            },
            refCourse.name
          )
      : undefined;
  const choosePage = (pageIndex: number | null) => {
    setSelected(pageIndex);
    setSelectedAd(null);
    setSelectedShape(null);
  };
  const chooseAd = (ref: { page: number; ad: number }) => {
    setSelected(ref.page);
    setSelectedAd(ref);
    setSelectedShape(null);
  };
  const chooseShape = (ref: IShapeRef) => {
    // A white area is on no page
    setSelected(ref.page >= 0 ? ref.page : null);
    setSelectedAd(null);
    setSelectedShape(ref);
  };
  // The holes in the frame belong to the frame they are shown in
  const chooseViewFrame = (frameId: string) => {
    setViewFrameId(frameId);
    if (selectedShape?.kind === 'cut') setSelectedShape(null);
    if (drawing === 'cut') setDrawing(null);
    // An advertisement that isn't in the other frame isn't chosen there
    const chosenAd = selectedAd ? layout?.pages[selectedAd.page]?.ads?.[selectedAd.ad] : undefined;
    if (chosenAd && !adShownInFrame(chosenAd, frameId || undefined)) setSelectedAd(null);
  };
  // A course of a shared template, or all of them (null)
  const chooseViewCourse = (courseId: number | null) => {
    setViewCourseId(courseId);
    const chosenAd = selectedAd ? templateLayout?.pages[selectedAd.page]?.ads?.[selectedAd.ad] : undefined;
    if (chosenAd && !adShownForCourse(chosenAd, courseId)) setSelectedAd(null);
  };

  const changeLayout = (change: (old: ICoursePrintLayout) => ICoursePrintLayout | null) =>
    setLayouts(old =>
      old.flatMap((l, index) => {
        if (index !== layoutIndex) return [l];
        const changed = change(l);
        return changed ? [changed] : [];
      })
    );
  const changePages = (change: (pages: ICoursePrintPage[]) => ICoursePrintPage[]) =>
    changeLayout(l => ({ ...l, pages: change(l.pages) }));
  const changePage = (pageIndex: number, values: Partial<ICoursePrintPage>) =>
    changePages(pages => pages.map((page, index) => (index === pageIndex ? { ...page, ...values } : page)));

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      messageApi.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const doesNotFit = (s: number, p: MapPaper) =>
    messageApi.warning(t('mapExport.CourseDoesNotFit', { paper: p, scale: formatScale(s) }), 6);

  // A layout placed for the course shown, in a shared template: the control descriptions of the other courses placed
  const shareLayout = async (made: ICoursePrintLayout): Promise<ICoursePrintLayout> => {
    if (!group || !datas) return made;
    const pages = await Promise.all(
      made.pages.map(async page => {
        const descriptions: Record<string, ICourseDescriptionPlace | null> = {};
        for (const course of courses)
          descriptions[course.courseId] =
            course.courseId === refCourse.courseId || !page.description
              ? page.description
              : await placeFor(
                  datas[course.courseId],
                  made,
                  page,
                  page.orientation ?? made.orientation,
                  page.description,
                  false
                );
        return { ...page, description: null, descriptions };
      })
    );
    return { ...made, pages };
  };

  // Another paper for the scale: its pages as they were (also from before it was saved), else as well as possible
  const choosePaper = (value: MapPaper) => {
    unselect();
    if (layouts.some(l => l.scale === scale && l.paper === value)) {
      setPapers(old => ({ ...old, [scale]: value }));
      return;
    }
    if (!data) return;
    void run(async () => {
      const auto = await autoCourseLayout(data.parts, data.ink, scale, value, frameLayouts, options);
      if (!auto) {
        doesNotFit(scale, value);
        return;
      }
      const shared = await shareLayout(auto);
      setLayouts(old => [...old.filter(l => !(l.scale === scale && l.paper === value)), shared]);
      setPapers(old => ({ ...old, [scale]: value }));
    });
  };

  // A scale is added (on the paper of the shown scale when the course fits on it, as well as possible) or removed (also
  // the last one, the course can't be saved until a scale is chosen)
  const changeScales = (values: number[]) => {
    if (!data) return;
    const added = values.filter(s => !chosenScales.includes(s));
    const kept = layouts.filter(l => values.includes(l.scale));
    if (added.length === 0) {
      setLayouts(kept);
      return;
    }
    void run(async () => {
      const auto = await autoLayouts(data.parts, data.origin, added, frameLayouts, options, data.ink, paper);
      added.filter(s => !auto.some(l => l.scale === s)).forEach(s => doesNotFit(s, paper));
      const shared = await Promise.all(auto.map(shareLayout));
      setLayouts([...kept, ...shared]);
      setPapers(old => ({ ...old, ...firstPapers(auto) }));
      if (auto.length > 0) setScale(auto[0].scale);
    });
  };

  // The pages of the scale and paper as well as possible again (in the orientation when it is given)
  const suggest = (orientation?: MapOrientation) =>
    data &&
    run(async () => {
      const auto = await autoCourseLayout(data.parts, data.ink, scale, paper, frameLayouts, options, orientation);
      if (!auto) {
        doesNotFit(scale, paper);
        return;
      }
      const shared = await shareLayout(auto);
      setSelected(null);
      setLayouts(old => [...old.filter(l => !(l.scale === scale && l.paper === paper)), shared]);
    });

  const partPages = layout
    ? layout.pages.map((page, index) => ({ page, index })).filter(p => p.page.part === partIndex)
    : [];
  const selectedPage = partPages.find(p => p.index === selected);
  // The size and columns of the control descriptions: the one of the chosen page, else the first one of the part (of
  // the first course when all courses of a template are shown)
  const descriptionPages = descriptionLayout?.pages ?? [];
  const shownDescription =
    (selectedPage ? descriptionPages[selectedPage.index]?.description : undefined) ??
    partPages.map(p => descriptionPages[p.index]?.description).find(d => d);
  const rowMm = shownDescription?.rowMm;
  const descriptionRows = part?.description?.rows ?? 0;
  const rowsPerColumn = shownDescription
    ? descriptionColumns(descriptionRows, shownDescription.rowsPerColumn).per
    : undefined;
  const columnCount = shownDescription ? descriptionColumns(descriptionRows, shownDescription.rowsPerColumn).count : 0;

  // The control description where it covers the least of the course on the page (in the orientation), its columns
  // and its moves in the frames kept
  // (for a course of a template: the page moved for it, its control description)
  const bestPlace = async (page: ICoursePrintPage, orientation: MapOrientation, courseId = refCourse.courseId) => {
    const course = datas?.[courseId];
    if (!course || !templateLayout) return null;
    const shift = group ? page.courseShifts?.[courseId] : undefined;
    const coursePage = shift ? { ...page, x: page.x + shift.dx, y: page.y + shift.dy } : page;
    const own = descriptionOfPage(page, courseId);
    const old = own ?? shownDescription;
    const place = await placeFor(course, { ...templateLayout, paper }, coursePage, orientation, old, !!own || !group);
    return place ? { ...place, rowMm: old?.rowMm ?? rowMm ?? DEFAULT_ROW_MM } : place;
  };
  // The control descriptions of the page placed for each course that is changed
  const withBestPlaces = async (
    page: ICoursePrintPage,
    orientation: MapOrientation,
    only?: (d: unknown) => boolean
  ) => {
    let placed = page;
    for (const courseId of group ? courses.map(c => c.courseId) : [refCourse.courseId]) {
      const own = descriptionOfPage(page, courseId);
      if (only && !only(own)) continue;
      placed = withDescription(placed, courseId, await bestPlace(page, orientation, courseId));
    }
    return placed;
  };

  // Next to the last page of the part, with a control description
  const addPage = () => {
    if (!layout || partPages.length === 0) return;
    // Next to the last page of the template (not as it is moved for a course)
    const last = templateLayout?.pages[partPages[partPages.length - 1].index] ?? partPages[partPages.length - 1].page;
    const frame = frameOf(last);
    if (!frame) return;
    const mpm = metersPerMm(scale, last.y);
    const newPage: ICoursePrintPage = {
      part: partIndex,
      orientation: orientationOf(last),
      x: last.x + (frame.mapWidth - options.overlapMm) * mpm,
      y: last.y,
      description: null
    };
    const index = layout.pages.length;
    void run(async () => {
      const placed = await withBestPlaces(newPage, orientationOf(newPage));
      changePages(pages => [...pages, placed]);
      setSelected(index);
    });
  };

  // A page of the part, at least one is left
  const removePage = () => {
    if (!selectedPage || partPages.length <= 1) return;
    changePages(pages => pages.filter((_, index) => index !== selectedPage.index));
    unselect();
  };

  // Portrait or landscape, the middle stays and the control description is placed again
  const turnPage = () => {
    if (!selectedPage) return;
    const { page, index } = selectedPage;
    const orientation: MapOrientation = orientationOf(page) === 'PORTRAIT' ? 'LANDSCAPE' : 'PORTRAIT';
    const template = templateLayout?.pages[index];
    if (!template) return;
    void run(async () => {
      // Placed again for the courses that have one on the page
      const placed = await withBestPlaces({ ...template, orientation }, orientation, own => !!own);
      changePage(index, { ...placed, orientation });
    });
  };

  // A page of a template moved for the course shown only, else for all
  const movePage = (pageIndex: number, x: number, y: number) => {
    const template = templateLayout?.pages[pageIndex];
    if (!template) return;
    if (courseChange && viewCourseId !== null) {
      const round = (value: number) => Math.round(value * 100) / 100;
      changePage(pageIndex, {
        courseShifts: {
          ...template.courseShifts,
          [viewCourseId]: { dx: round(x - template.x), dy: round(y - template.y) }
        }
      });
    } else changePage(pageIndex, { x, y });
  };
  const resetPageShift = () => {
    if (!selectedPage || viewCourseId === null) return;
    const shifts = { ...templateLayout?.pages[selectedPage.index]?.courseShifts };
    delete shifts[viewCourseId];
    changePage(selectedPage.index, { courseShifts: Object.keys(shifts).length > 0 ? shifts : undefined });
  };

  // How much it is moved, larger and turned in the shown frame
  const withShift = <T extends { frames?: Record<string, IFrameShift> }>(item: T, shift: IFrameShift | null): T => {
    if (!viewFrame) return item;
    const frames = { ...item.frames };
    if (shift) frames[viewFrame.id] = shift;
    else delete frames[viewFrame.id];
    return { ...item, frames: Object.keys(frames).length > 0 ? frames : undefined };
  };

  // The control description stays on its page: inside its map without a frame, in a frame it is moved in that frame
  // (inside the paper, over the frame too)
  const moveDescription = (pageIndex: number, left: number, top: number) => {
    const page = layout?.pages[pageIndex];
    const frame = page ? shownFrameOf(page) : undefined;
    if (!page?.description || !frame || !part?.description) return;
    const rect = pageRect(page, scale, frame);
    const x = (left - rect.left) / rect.mpm;
    const y = (rect.top - top) / rect.mpm;
    const rows = part.description.rows;
    const description = viewFrame
      ? withShift(page.description, {
          dx: x - descriptionInFrame(page.description, rows, frame).baseX,
          dy: y - descriptionInFrame(page.description, rows, frame).baseY
        })
      : basePlace({ ...page.description, x, y }, rows, frame);
    changePages(pages =>
      pages.map((p, index) => (index === pageIndex ? withDescription(p, refCourse.courseId, description) : p))
    );
  };

  // The control description of the chosen page where it is placed without a frame, in the shown frame
  const resetDescription = () => {
    const description = selectedPage?.page.description;
    if (!selectedPage || !description) return;
    changePages(pages =>
      pages.map((p, index) =>
        index === selectedPage.index ? withDescription(p, refCourse.courseId, withShift(description, null)) : p
      )
    );
  };

  // The page a point (mercator) is on, the chosen page first, else the nearest page of the part
  const pageAt = (x: number, y: number) => {
    if (partPages.length === 0) return undefined;
    const distance = (page: ICoursePrintPage) => {
      const frame = shownFrameOf(page);
      if (!frame) return Infinity;
      const rect = pageRect(page, scale, frame);
      const inside = x >= rect.left && x <= rect.right && y >= rect.bottom && y <= rect.top;
      return inside
        ? selected !== null && page === layout?.pages[selected]
          ? -1
          : 0
        : Math.hypot(x - page.x, y - page.y);
    };
    return partPages.reduce((best, p) => (distance(p.page) < distance(best.page) ? p : best));
  };

  // An advertisement of the library on the page the point is on (the chosen page, else the nearest), 1/4 of the map
  // wide, the point in its middle: without a frame in all frames, in a frame only in that frame (placed in it)
  const dropAd = (adId: number, x: number, y: number) => {
    const ad = ads.find(a => a.adId === adId);
    const target = pageAt(x, y);
    if (!ad || !target) return;
    const frame = shownFrameOf(target.page);
    if (!frame) return;
    const rect = pageRect(target.page, scale, frame);
    // As the same picture elsewhere, else as large as the others: on the page, the course, the package
    const width = defaultAdWidth(
      adId,
      id => {
        const picture = ads.find(a => a.adId === id);
        return picture ? picture.height / picture.width : undefined;
      },
      [target.page.ads ?? [], layouts.flatMap(l => l.pages.flatMap(page => page.ads ?? [])), packageAds],
      frame
    );
    const pageAd: ICoursePageAd = {
      adId,
      x: (x - rect.left) / rect.mpm,
      y: (rect.top - y) / rect.mpm,
      width,
      rotation: 0,
      // In a frame only there, for a course of a template (without a frame) only for it
      ...(viewFrame
        ? { onlyFrame: viewFrame.id }
        : courseChange && viewCourseId !== null
          ? { onlyCourse: viewCourseId }
          : {})
    };
    const placed = adInFrame(pageAd, ad.height / ad.width, frame);
    // Added to the advertisements of the template page (the shown page has them as they are for the course)
    const templateAds = templateLayout?.pages[target.index]?.ads ?? [];
    const adIndex = templateAds.length;
    changePage(target.index, { ads: [...templateAds, { ...pageAd, x: placed.baseX, y: placed.baseY }] });
    chooseAd({ page: target.index, ad: adIndex });
  };

  const changeAd = (ref: { page: number; ad: number }, change: (old: ICoursePageAd) => ICoursePageAd | null) =>
    changePages(pages =>
      pages.map((page, index) =>
        index !== ref.page
          ? page
          : {
              ...page,
              ads: (page.ads ?? []).flatMap((old, adIndex) => {
                if (adIndex !== ref.ad) return [old];
                const changed = change(old);
                return changed ? [changed] : [];
              })
            }
      )
    );

  // The middle of an advertisement: inside its map without a frame, moved in the shown frame
  const moveAd = (ref: { page: number; ad: number }, x: number, y: number) => {
    const page = layout?.pages[ref.page];
    const pageAd = page?.ads?.[ref.ad];
    const ad = ads.find(a => a.adId === pageAd?.adId);
    const frame = page ? shownFrameOf(page) : undefined;
    if (!page || !pageAd || !ad || !frame) return;
    const rect = pageRect(page, scale, frame);
    const mmX = (x - rect.left) / rect.mpm;
    const mmY = (rect.top - y) / rect.mpm;
    changeAd(ref, old => {
      // As it is for the course shown (moved for it in a template)
      const shown = group ? courseAd(old, viewCourseId) : old;
      if (viewFrame) {
        const { baseX, baseY } = adInFrame(shown, ad.height / ad.width, frame);
        const shift = old.frames?.[viewFrame.id];
        return withShift(old, { ...shift, dx: mmX - baseX, dy: mmY - baseY });
      }
      const placed = adInFrame({ ...shown, x: mmX, y: mmY }, ad.height / ad.width, frame);
      if (forCourse(old) && viewCourseId !== null) {
        const shift = old.courses?.[viewCourseId];
        return withCourseShift(old, { ...shift, dx: placed.baseX - old.x, dy: placed.baseY - old.y });
      }
      return { ...old, x: placed.baseX, y: placed.baseY };
    });
  };

  // An advertisement of a template changed for the course shown only: not in a frame, not one of only that course
  const forCourse = (pageAd: ICoursePageAd) => courseChange && !viewFrame && pageAd.onlyCourse === undefined;
  // How much it is moved, larger and turned for the course shown
  const withCourseShift = (pageAd: ICoursePageAd, shift: IFrameShift | null): ICoursePageAd => {
    if (viewCourseId === null) return pageAd;
    const shifts = { ...pageAd.courses };
    if (shift) shifts[viewCourseId] = shift;
    else delete shifts[viewCourseId];
    return { ...pageAd, courses: Object.keys(shifts).length > 0 ? shifts : undefined };
  };

  const selectedPageAd = selectedAd ? layout?.pages[selectedAd.page]?.ads?.[selectedAd.ad] : undefined;
  const selectedTemplateAd = selectedAd ? templateLayout?.pages[selectedAd.page]?.ads?.[selectedAd.ad] : undefined;
  const selectedAdShift = viewFrame
    ? selectedPageAd?.frames?.[viewFrame.id]
    : courseChange && viewCourseId !== null
      ? selectedTemplateAd?.courses?.[viewCourseId]
      : undefined;
  const selectedPageShift =
    courseChange && viewCourseId !== null && selectedPage
      ? templateLayout?.pages[selectedPage.index]?.courseShifts?.[viewCourseId]
      : undefined;

  // Wider or narrower and turned (the width and rotation in the shown frame): without a frame for all frames, in a
  // frame only there
  const sizeAd = (ref: IAdRef, width: number | null, rotation: number | null) =>
    changeAd(ref, old => {
      const shown = group ? courseAd(old, viewCourseId) : old;
      if (viewFrame) {
        const shift = old.frames?.[viewFrame.id] ?? { dx: 0, dy: 0 };
        return withShift(old, {
          ...shift,
          scale: width !== null ? width / shown.width : shift.scale,
          rotation: rotation !== null ? rotation - shown.rotation : shift.rotation
        });
      }
      if (forCourse(old) && viewCourseId !== null) {
        const shift = old.courses?.[viewCourseId] ?? { dx: 0, dy: 0 };
        return withCourseShift(old, {
          ...shift,
          scale: width !== null ? width / old.width : shift.scale,
          rotation: rotation !== null ? rotation - old.rotation : shift.rotation
        });
      }
      return { ...old, width: width ?? old.width, rotation: rotation ?? old.rotation };
    });

  // Without a frame from all frames, in a frame only from that frame (one of only that frame is removed). For a course
  // of a template only from it (one of only that course is removed).
  const removeAd = (ref: IAdRef) => {
    changeAd(ref, old => {
      if (viewFrame && !old.onlyFrame)
        return { ...withShift(old, null), hiddenFrames: [...(old.hiddenFrames ?? []), viewFrame.id] };
      if (forCourse(old) && viewCourseId !== null)
        return { ...withCourseShift(old, null), hiddenCourses: [...(old.hiddenCourses ?? []), viewCourseId] };
      return null;
    });
    setSelectedAd(null);
  };

  // As without a frame, as for all courses
  const resetAd = () =>
    selectedAd && changeAd(selectedAd, old => (viewFrame ? withShift(old, null) : withCourseShift(old, null)));

  // Mm (rounded) from the upper left corner of the map of the page in the shown frame, or of its paper
  const cornersInMm = (page: ICoursePrintPage, corners: number[][], onPaper: boolean) => {
    const frame = shownFrameOf(page);
    if (!frame) return null;
    const rect = pageRect(page, scale, frame);
    const left = rect.left - (onPaper ? (frame.mapX ?? 0) * rect.mpm : 0);
    const top = rect.top + (onPaper ? (frame.mapY ?? 0) * rect.mpm : 0);
    const round = (value: number) => Math.round(value * 100) / 100;
    return corners.map(([x, y]) => [round((x - left) / rect.mpm), round((top - y) / rect.mpm)]);
  };

  // Mercator rounded to cm
  const roundedCorners = (corners: number[][], dx = 0, dy = 0) =>
    corners.map(([x, y]) => [Math.round((x - dx) * 100) / 100, Math.round((y - dy) * 100) / 100]);

  // A white area of the course (where it is placed without a frame, on all pages) or a hole in the frame shown (on the
  // page the first corner is on)
  const drawShape = (kind: ShapeKind, corners: number[][]) => {
    setDrawing(null);
    if (kind === 'white') {
      setWhiteAreas(old => [...old, { points: roundedCorners(corners) }]);
      chooseShape({ page: -1, kind, index: whiteAreas.length });
      return;
    }
    const target = pageAt(corners[0][0], corners[0][1]);
    const points = target ? cornersInMm(target.page, corners, true) : null;
    if (!target || !points) return;
    if (viewFrame) {
      const cuts = target.page.frameCuts ?? {};
      const holes = cuts[viewFrame.id] ?? [];
      changePage(target.index, { frameCuts: { ...cuts, [viewFrame.id]: [...holes, points] } });
      chooseShape({ page: target.index, kind, index: holes.length });
    }
  };

  // A white area moved as a whole: without a frame in all frames, in a frame only there. A corner: the shape in all
  // frames (a move in the frame stays). A hole in the frame shown.
  const changeShape = (ref: IShapeRef, corners: number[][], moved: boolean) => {
    if (ref.kind === 'white') {
      setWhiteAreas(old =>
        old.map((area, index) => {
          if (index !== ref.index) return area;
          if (viewFrame && moved) {
            const round = (value: number) => Math.round(value * 100) / 100;
            return withShift(area, {
              dx: round(corners[0][0] - area.points[0][0]),
              dy: round(corners[0][1] - area.points[0][1])
            });
          }
          const shift = viewFrame ? area.frames?.[viewFrame.id] : undefined;
          return { ...area, points: roundedCorners(corners, shift?.dx, shift?.dy) };
        })
      );
      return;
    }
    const page = layout?.pages[ref.page];
    const points = page ? cornersInMm(page, corners, true) : null;
    if (!page || !points) return;
    if (viewFrame) {
      const cuts = page.frameCuts ?? {};
      changePage(ref.page, {
        frameCuts: {
          ...cuts,
          [viewFrame.id]: (cuts[viewFrame.id] ?? []).map((hole, index) => (index === ref.index ? points : hole))
        }
      });
    }
  };

  const selectedWhite = selectedShape?.kind === 'white' ? whiteAreas[selectedShape.index] : undefined;
  const selectedCut =
    selectedShape?.kind === 'cut' && viewFrame
      ? layout?.pages[selectedShape.page]?.frameCuts?.[viewFrame.id]?.[selectedShape.index]
      : undefined;

  const removeShape = () => {
    if (selectedShape?.kind === 'white') {
      setWhiteAreas(old => old.filter((_, index) => index !== selectedShape.index));
      setSelectedShape(null);
      return;
    }
    const page = selectedShape ? layout?.pages[selectedShape.page] : undefined;
    if (!selectedShape || !page) return;
    if (viewFrame) {
      const cuts = { ...page.frameCuts };
      const holes = (cuts[viewFrame.id] ?? []).filter((_, index) => index !== selectedShape.index);
      if (holes.length > 0) cuts[viewFrame.id] = holes;
      else delete cuts[viewFrame.id];
      changePage(selectedShape.page, { frameCuts: Object.keys(cuts).length > 0 ? cuts : undefined });
    }
    setSelectedShape(null);
  };

  // The chosen white area where it is placed without a frame, in the shown frame
  const resetShape = () => {
    if (selectedShape?.kind !== 'white') return;
    setWhiteAreas(old => old.map((area, index) => (index === selectedShape.index ? withShift(area, null) : area)));
  };

  const toggleDrawing = (kind: ShapeKind) => {
    setDrawing(old => (old === kind ? null : kind));
    setSelectedShape(null);
  };

  // A control description of the courses that are changed (all of a template when all are shown) on the chosen page,
  // else on all pages of the part
  const changeDescriptions = (
    change: (description: ICourseDescriptionPlace, rows: number, frame: IMapLayout) => ICourseDescriptionPlace
  ) =>
    changePages(pages =>
      pages.map((page, index) => {
        const frame = frameOf(page);
        if (page.part !== partIndex || !frame || (selected !== null && index !== selected)) return page;
        return descriptionCourseIds.reduce((changed, courseId) => {
          const description = descriptionOfPage(changed, courseId);
          const rows = datas?.[courseId]?.parts[partIndex]?.description?.rows;
          return description && rows ? withDescription(changed, courseId, change(description, rows, frame)) : changed;
        }, page);
      })
    );

  // The rows in each column of the control descriptions
  const changeRowsPerColumn = (value: number) =>
    changeDescriptions((description, rows, frame) =>
      basePlace({ ...description, rowsPerColumn: value >= rows ? undefined : value }, rows, frame, description)
    );

  // The control description on the chosen page or not
  // (for the courses that are changed)
  const showDescription = (show: boolean) => {
    const template = selectedPage ? templateLayout?.pages[selectedPage.index] : undefined;
    if (!selectedPage || !template) return;
    const { index } = selectedPage;
    void run(async () => {
      let changed = template;
      for (const courseId of descriptionCourseIds)
        changed = withDescription(
          changed,
          courseId,
          show ? await bestPlace(template, orientationOf(template), courseId) : null
        );
      changePage(index, changed);
    });
  };

  // Larger or smaller, the corner of the anchor stays (inside the map): on the chosen page, else on all pages of the part
  const changeRowMm = (value: number) =>
    changeDescriptions((description, rows, frame) =>
      basePlace({ ...description, rowMm: value }, rows, frame, description)
    );

  // Where it covers as little of the course as possible: on the chosen page, else on all pages of the part
  // (for the courses that are changed, the ones that have one on the page)
  const placeDescriptions = () => {
    if (!part?.description || !templateLayout) return;
    const targets = (selectedPage ? [selectedPage] : partPages).map(({ index }) => index);
    void run(async () => {
      const placed: Record<number, ICoursePrintPage> = {};
      for (const index of targets) {
        let page = templateLayout.pages[index];
        for (const courseId of descriptionCourseIds)
          if (descriptionOfPage(page, courseId))
            page = withDescription(page, courseId, await bestPlace(page, orientationOf(page), courseId));
        placed[index] = page;
      }
      changePages(pages => pages.map((page, index) => placed[index] ?? page));
    });
  };

  const save = () => {
    setSaving(true);
    // A template: the layouts of each course made from it
    const courseLayouts = group
      ? Object.fromEntries(
          courses.map(c => [c.courseId, withOutlines(courseLayoutsOfTemplate(savedLayouts, c.courseId))])
        )
      : undefined;
    onSave(withOutlines(savedLayouts), whiteAreas, courseLayouts)
      .then(onClose)
      .catch(e => setError(errorText(e)))
      .finally(() => setSaving(false));
  };

  const pageCount = layout?.pages.length ?? 0;

  return (
    <LayoutModal
      open
      destroyOnHidden
      width="max(1000px, calc(100vw - 24px))"
      style={{ top: 12, paddingBottom: 0 }}
      title={
        <Space size={8}>
          {`${t('mapExport.PrintLayout')} · ${title}`}
          <HelpIcon text={t('mapExport.PrintLayoutInfo')} />
          {group ? <Tag color="purple">{t('mapExport.SharedTemplate')}</Tag> : null}
        </Space>
      }
      okText={t('common.Save')}
      cancelText={t('mapExport.Cancel')}
      okButtonProps={{ disabled: !data || savedLayouts.length === 0 || busy, loading: saving }}
      onCancel={onClose}
      onOk={save}
    >
      {contextHolder}
      <LayoutColumn>
        {error ? <Alert showIcon type="error" title={error} /> : null}
        {outlineFailures.length > 0 ? (
          <Alert
            showIcon
            type="warning"
            title={t('mapExport.AdOutlineFailed', {
              titles: outlineFailures.map(f => f.title).join(', '),
              error: outlineFailures[0].error
            })}
          />
        ) : null}
        {!data && !error ? <Spin /> : null}
        {data?.parts.some(p => !p.points?.length) ? (
          <Alert showIcon type="warning" title={t('mapExport.NoControlPoints')} />
        ) : null}
        {data ? (
          <>
            <Space wrap size={[16, 8]}>
              <Typography.Text strong>{t('mapExport.PrintScales')}</Typography.Text>
              <Checkbox.Group
                value={chosenScales}
                disabled={busy}
                options={[...new Set([...scales, ...chosenScales])]
                  .sort((a, b) => b - a)
                  .map(s => ({ value: s, label: formatScale(s) }))}
                onChange={values => changeScales(values as number[])}
              />
              {chosenScales.length === 0 ? (
                <Typography.Text type="danger">{t('mapExport.ChooseScale')}</Typography.Text>
              ) : null}
              {chosenScales.length > 1 ? (
                <Segmented<number>
                  value={scale}
                  options={chosenScales.map(s => ({ value: s, label: formatScale(s) }))}
                  onChange={setScale}
                />
              ) : null}
              <Tooltip title={t('mapExport.PaperOfScaleInfo', { scale: formatScale(scale) })}>
                <Segmented<MapPaper>
                  value={paper}
                  disabled={busy}
                  options={mapPapers.map(p => ({ value: p, label: p }))}
                  onChange={choosePaper}
                />
              </Tooltip>
              {data.parts.length > 1 ? (
                <Segmented<number>
                  value={partIndex}
                  options={data.parts.map((_, index) => ({
                    value: index,
                    label: t('mapExport.Part', { part: index + 1 })
                  }))}
                  onChange={choosePart}
                />
              ) : null}
              <Typography.Text type="secondary">{t('mapExport.PageCount', { count: pageCount })}</Typography.Text>
            </Space>
            <Space wrap size={[8, 8]}>
              <Button
                icon={<ThunderboltOutlined />}
                disabled={busy}
                onClick={() => suggest(pageOrientation === 'MIXED' ? undefined : pageOrientation)}
              >
                {t('mapExport.AutoLayout')}
              </Button>
              {layout ? (
                <Radio.Group
                  value={pageOrientation}
                  disabled={busy}
                  optionType="button"
                  options={[
                    { value: 'MIXED', label: t('mapExport.MixedOrientation') },
                    ...mapOrientations.map(o => ({ value: o, label: t(`mapExport.${o}`) }))
                  ]}
                  onChange={e => suggest(e.target.value === 'MIXED' ? undefined : e.target.value)}
                />
              ) : null}
              <Button icon={<PlusOutlined />} disabled={busy || !layout} onClick={addPage}>
                {t('mapExport.AddPage')}
              </Button>
              {busy ? <Spin size="small" /> : null}
            </Space>
            <Space wrap size={[8, 8]}>
              {selectedPage ? (
                <>
                  <Typography.Text strong>
                    {t('mapExport.ChosenPage', { page: partPages.indexOf(selectedPage) + 1 })}
                  </Typography.Text>
                  <Button icon={<RotateRightOutlined />} disabled={busy} onClick={turnPage}>
                    {t(
                      orientationOf(selectedPage.page) === 'PORTRAIT'
                        ? 'mapExport.TurnLandscape'
                        : 'mapExport.TurnPortrait'
                    )}
                  </Button>
                  <Button icon={<DeleteOutlined />} disabled={busy || partPages.length <= 1} onClick={removePage}>
                    {t('mapExport.RemovePage')}
                  </Button>
                  {selectedPageShift ? (
                    <Button icon={<UndoOutlined />} onClick={resetPageShift}>
                      {t('mapExport.AsForAllCourses')}
                    </Button>
                  ) : null}
                  {part?.description ? (
                    <Space size={4}>
                      <Switch
                        // Of the first course when all courses of a template are shown
                        checked={!!descriptionPages[selectedPage.index]?.description}
                        disabled={busy}
                        onChange={showDescription}
                      />
                      <Typography.Text>{t('mapExport.DescriptionOnPage')}</Typography.Text>
                    </Space>
                  ) : null}
                </>
              ) : (
                <HelpIcon text={t('mapExport.ChoosePageInfo')} />
              )}
              {part?.description ? (
                <>
                  <Typography.Text strong style={{ marginLeft: 8 }}>
                    {t(selectedPage ? 'mapExport.ControlDescription' : 'mapExport.ControlDescriptions')}
                  </Typography.Text>
                  <Button
                    icon={<MinusOutlined />}
                    aria-label={t('mapExport.Smaller')}
                    disabled={busy || rowMm === undefined || rowMm <= MIN_ROW_MM}
                    onClick={() =>
                      rowMm !== undefined && changeRowMm(Math.max(MIN_ROW_MM, Math.round((rowMm - 0.5) * 2) / 2))
                    }
                  />
                  <InputNumber
                    min={MIN_ROW_MM}
                    max={MAX_ROW_MM}
                    step={0.5}
                    value={rowMm}
                    disabled={busy || rowMm === undefined}
                    suffix={t('mapExport.RowMm')}
                    style={{ width: 130 }}
                    onChange={value => typeof value === 'number' && changeRowMm(value)}
                  />
                  <Button
                    icon={<PlusOutlined />}
                    aria-label={t('mapExport.Larger')}
                    disabled={busy || rowMm === undefined || rowMm >= MAX_ROW_MM}
                    onClick={() =>
                      rowMm !== undefined && changeRowMm(Math.min(MAX_ROW_MM, Math.round((rowMm + 0.5) * 2) / 2))
                    }
                  />
                  <InputNumber
                    min={Math.ceil(descriptionRows / MAX_DESCRIPTION_COLUMNS)}
                    max={descriptionRows}
                    step={1}
                    value={rowsPerColumn}
                    disabled={busy || rowsPerColumn === undefined}
                    suffix={t('mapExport.RowsPerColumn')}
                    style={{ width: 170 }}
                    onChange={value => typeof value === 'number' && changeRowsPerColumn(value)}
                  />
                  {columnCount > 1 ? (
                    <Typography.Text type="secondary">{t('mapExport.Columns', { count: columnCount })}</Typography.Text>
                  ) : null}
                  <Button disabled={busy || !layout} onClick={placeDescriptions}>
                    {t(selectedPage ? 'mapExport.PlaceDescription' : 'mapExport.PlaceDescriptions')}
                  </Button>
                  {viewFrame && selectedPage?.page.description?.frames?.[viewFrame.id] ? (
                    <Button icon={<UndoOutlined />} onClick={resetDescription}>
                      {t('mapExport.ResetInFrame')}
                    </Button>
                  ) : null}
                </>
              ) : null}
            </Space>
            {adImageUrl ? (
              <Space wrap size={[8, 8]} align="center">
                <Typography.Text strong>{t('mapExport.Ads')}</Typography.Text>
                {ads.length === 0 ? (
                  <Typography.Text type="secondary">{t('mapExport.NoAdsInLibrary')}</Typography.Text>
                ) : (
                  <>
                    {ads.map(ad => (
                      <AdThumb
                        key={ad.adId}
                        draggable
                        src={adImageUrl(ad.adId)}
                        alt={ad.title}
                        title={ad.title}
                        onDragStart={event => {
                          // Only the advertisement, not the picture as a link or a file
                          event.dataTransfer.clearData();
                          event.dataTransfer.setData(AD_MIME, String(ad.adId));
                          event.dataTransfer.effectAllowed = 'copy';
                          draggedAdId = ad.adId;
                        }}
                        onDragEnd={() => {
                          draggedAdId = null;
                        }}
                      />
                    ))}
                    {!selectedPageAd ? (
                      <Typography.Text type="secondary">{t('mapExport.DragAdInfo')}</Typography.Text>
                    ) : null}
                  </>
                )}
                {selectedPageAd ? (
                  <>
                    <Typography.Text type="secondary">{t('mapExport.AdHandlesInfo')}</Typography.Text>
                    {selectedAdShift ? (
                      <Button icon={<UndoOutlined />} onClick={resetAd}>
                        {t(viewFrame ? 'mapExport.ResetInFrame' : 'mapExport.AsForAllCourses')}
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </Space>
            ) : null}
            <Space wrap size={[8, 8]} align="center">
              {group ? (
                <>
                  <Typography.Text strong>{t('mapExport.ShowCourse')}</Typography.Text>
                  <Radio.Group
                    value={viewCourseId ?? 0}
                    optionType="button"
                    options={[
                      { value: 0, label: t('mapExport.AllCourses') },
                      ...courses.map(course => ({ value: course.courseId, label: course.name }))
                    ]}
                    onChange={e => chooseViewCourse(e.target.value === 0 ? null : e.target.value)}
                  />
                  <HelpIcon text={t(viewCourseId === null ? 'mapExport.AllCoursesInfo' : 'mapExport.ShowCourseInfo')} />
                </>
              ) : null}
              {viewFrames.length > 0 && frameImageUrl ? (
                <>
                  <Typography.Text strong>{t('mapExport.ShowInFrame')}</Typography.Text>
                  <Radio.Group
                    value={viewFrameId}
                    optionType="button"
                    options={[
                      { value: '', label: t('mapExport.NoFrame') },
                      ...viewFrames.map(frame => ({ value: frame.id, label: frame.label }))
                    ]}
                    onChange={e => chooseViewFrame(e.target.value)}
                  />
                  {viewFrame ? <HelpIcon text={t('mapExport.ShowInFrameInfo')} /> : null}
                </>
              ) : null}
              <Typography.Text strong style={{ marginLeft: 8 }}>
                {t('mapExport.Areas')}
              </Typography.Text>
              <HelpIcon text={t('mapExport.AreasInfo')} />
              <Button
                type={drawing === 'white' ? 'primary' : 'default'}
                icon={<EditOutlined />}
                onClick={() => toggleDrawing('white')}
              >
                {t('mapExport.DrawWhiteArea')}
              </Button>
              {viewFrame ? (
                <Button
                  danger
                  type={drawing === 'cut' ? 'primary' : 'default'}
                  icon={<ScissorOutlined />}
                  onClick={() => toggleDrawing('cut')}
                >
                  {t('mapExport.CutFrame', { frame: viewFrame.label })}
                </Button>
              ) : null}
              {drawing ? <Typography.Text type="secondary">{t('mapExport.DrawAreaInfo')}</Typography.Text> : null}
              {!drawing && (selectedWhite || selectedCut) ? (
                <>
                  <Typography.Text strong style={{ marginLeft: 8 }}>
                    {t(selectedWhite ? 'mapExport.ChosenWhiteArea' : 'mapExport.ChosenCut')}
                  </Typography.Text>
                  {viewFrame && selectedWhite?.frames?.[viewFrame.id] ? (
                    <Button icon={<UndoOutlined />} onClick={resetShape}>
                      {t('mapExport.ResetInFrame')}
                    </Button>
                  ) : null}
                  <Button icon={<DeleteOutlined />} onClick={removeShape}>
                    {t('mapExport.RemoveArea')}
                  </Button>
                  <Typography.Text type="secondary">{t('mapExport.EditAreaInfo')}</Typography.Text>
                </>
              ) : null}
            </Space>
            {layout && part ? (
              <CourseLayoutMap
                tileLayer={tileLayer}
                origin={data.origin}
                part={part}
                partIndex={partIndex}
                layout={layout}
                frameOf={shownFrameOf}
                frameId={viewFrame?.id}
                whiteAreas={whiteAreas}
                frameImageUrl={pageFrameImageUrl}
                ads={ads}
                adImageUrl={adImageUrl ?? noAdImage}
                outlines={outlines}
                courseId={group ? viewCourseId : undefined}
                otherParts={otherParts}
                selected={selected}
                selectedAd={selectedAd}
                drawing={drawing}
                selectedShape={selectedShape}
                onSelect={choosePage}
                onSelectAd={chooseAd}
                onMovePage={movePage}
                onMoveDescription={moveDescription}
                onMoveAd={moveAd}
                onSizeAd={sizeAd}
                onRemoveAd={removeAd}
                onDropAd={dropAd}
                onSelectShape={chooseShape}
                onDrawShape={drawShape}
                onChangeShape={changeShape}
              />
            ) : !busy && chosenScales.length > 0 ? (
              <Alert
                showIcon
                type="warning"
                title={t('mapExport.CourseDoesNotFit', { paper, scale: formatScale(scale) })}
              />
            ) : null}
          </>
        ) : null}
      </LayoutColumn>
    </LayoutModal>
  );
};

export default CourseLayoutModal;
