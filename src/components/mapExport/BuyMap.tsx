import {
  CalendarOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  DownOutlined,
  EnvironmentOutlined,
  NodeIndexOutlined,
  PlusOutlined,
  RightOutlined
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Descriptions,
  Dropdown,
  Empty,
  Form,
  Input,
  InputNumber,
  Radio,
  Result,
  Row,
  Segmented,
  Select,
  Space,
  Spin,
  Steps,
  Tag,
  Typography
} from 'antd';
import dayjs from 'dayjs';
import { observer } from 'mobx-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { styled } from 'styled-components';
import {
  IMapCourse,
  IMapLayerYears,
  IMapYears,
  IMapExportConfigResponse,
  IMapExportTrack,
  IMapTrackPage,
  IMapOrderRequest,
  IMapOrderStatus,
  IMapPackage,
  IMapPreviewResponse,
  IMapPrintInfo,
  IMapQuoteItem,
  IMapQuoteResponse,
  IMyMapOrdersResponse,
  mapExportNewMinPercent,
  MapOrientation,
  MapOrientationChoice,
  mapOrientations,
  MapPaper,
  mapPapers,
  MapDelivery,
  mapPackageGroups,
  MapPaymentMethod,
  mapQualities,
  MapQuality
} from '../../models/mapExportModel';
import { PostJsonData } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';
import { getMapInvoicePdf } from '../../utils/pdfMapInvoice';
import { useIsMobile } from '../../utils/useIsMobile';
import { errorText, formatMoney } from '../invoices/invoiceHelper';
import SwishPaymentModal from '../invoices/SwishPaymentModal';
import FullScreenWizard from '../styled/FullscreenWizard';
import { DifficultyLabel } from './Difficulty';
import DownloadOrder from './DownloadOrder';
import ExtentMap from './ExtentMap';
import FrameExamples from './FrameExamples';
import {
  effectiveZoom,
  exportLayers,
  findLayout,
  findTileLayer,
  formatMegabytes,
  formatScale,
  formatScales,
  packageScales,
  drawnYearsText,
  formatAreaPercent,
  formatYears,
  frameName,
  gridEstimate,
  gridPages,
  IPageEstimate,
  lowestOldPrice,
  lowestPrice,
  mapPrice,
  pageEstimate,
  pagePriceGroups,
  printFirstDate,
  printInfoProblem,
  printLastDate,
  latOf,
  lngOf,
  sharpnessDpi
} from './mapExportHelper';
import { IStoredMapOrder, removeStoredMapOrder, storedMapOrders, storeMapOrder } from './mapExportStorage';
import { relayMaps } from './ocad/relay';
import PreviewCarousel, { IPreviewSlide } from './PreviewCarousel';
import QualityExamples from './QualityExamples';
import { autoTrackPages, trackGroups, TrackPagesMode } from './trackLayout';

type StepKey = 'product' | 'courses' | 'paper' | 'extent' | 'pay' | 'download';

/** A course of the package on a paper in a scale (the same course can be chosen several times) */
interface ICourseChoice {
  key: number;
  courseId: number;
  paper: MapPaper;
  orientation: MapOrientationChoice;
  scale: number;
  copies: number;
  /** A relay course: the legs, the first team and the number of teams (a map of each team on each leg) */
  legs?: number[];
  firstTeam?: number;
  teams?: number;
}

// Looks like something to click: a shadow, lifted under the mouse, and a button at the bottom
const ProductCard = styled(Card)<{ $selected: boolean }>`
  height: 100%;
  display: flex;
  flex-direction: column;
  cursor: pointer;
  border-color: ${props => (props.$selected ? '#5882e4' : '#d9d9d9')};
  box-shadow: ${props =>
    props.$selected
      ? '0 0 0 2px rgba(88, 130, 228, 0.4)'
      : '0 1px 3px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)'};
  transition:
    border-color 0.2s,
    box-shadow 0.2s,
    transform 0.2s;
  &:hover {
    border-color: #5882e4;
    box-shadow: 0 4px 14px rgba(88, 130, 228, 0.28);
    transform: translateY(-2px);
  }
  &:active {
    transform: translateY(0);
  }
  .ant-card-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
`;

// Room above and beside the cards: the content of the wizard scrolls and cuts what is outside it, the chosen card has a
// ring and a card under the mouse is lifted with a shadow
const ProductCards = styled.div`
  padding: 8px 4px 4px;
`;

const CardFooter = styled.div`
  margin-top: auto;
  padding-top: 4px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

// When the maps are drawn, clearly in the first step
const YearsLine = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 6px;
  background: #f0f5ff;
  color: #1d39c4;
  font-weight: 600;
`;

const YearsNote = styled.span`
  font-weight: normal;
`;

const Rows = styled.div`
  border: 1px solid #f0f0f0;
  border-radius: 8px;
`;

const RowItem = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  & + & {
    border-top: 1px solid #f0f0f0;
  }
`;

const ChoiceCard = styled.div<{ $error: boolean }>`
  border: 1px solid ${props => (props.$error ? '#ffccc7' : '#d9d9d9')};
  background: ${props => (props.$error ? '#fff2f0' : '#ffffff')};
  border-radius: 8px;
  padding: 8px 12px;
  margin-bottom: 8px;
`;

const Footer = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

const courseFacts = (course: IMapCourse) =>
  [
    course.length > 0 ? `${(course.length / 1000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} km` : '',
    course.climb > 0 ? `${course.climb} m` : ''
  ]
    .filter(text => text)
    .join(', ');

// As on the server (characters, not UTF-16 units)
const MAP_TITLE_MAX_LENGTH = 50;
const characterCount = (text: string) => [...text].length;

/** The symbol of a track as a small picture */
const TrackSymbol = ({ track }: { track: IMapExportTrack }) =>
  track.symbolSvg ? (
    <img
      alt=""
      width={16}
      height={16}
      style={{ verticalAlign: 'middle' }}
      src={`data:image/svg+xml;utf8,${encodeURIComponent(track.symbolSvg)}`}
    />
  ) : null;

/** The two lines of a track in its colour */
const TrackLines = styled.span<{ $color: string }>`
  display: inline-block;
  width: 22px;
  height: 7px;
  vertical-align: middle;
  border-top: 2px solid ${props => props.$color};
  border-bottom: 2px solid ${props => props.$color};
`;

const trackKm = (meters: number) => `${(meters / 1000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} km`;

/** 1 to max pages across or down */
const pageCountOptions = (max: number) =>
  Array.from({ length: Math.max(1, max) }, (_, index) => ({ value: index + 1, label: String(index + 1) }));

const BuyMap = observer(() => {
  const { t, i18n } = useTranslation();
  const { clubModel, sessionModel, globalStateModel } = useMobxStore();
  const isMobile = useIsMobile();
  const url = clubModel.mapExport?.url;
  const [config, setConfig] = useState<IMapExportConfigResponse>();
  const [loadError, setLoadError] = useState<string>();
  const [step, setStep] = useState<StepKey>('product');
  const [packageId, setPackageId] = useState<number | null>();
  const [quality, setQuality] = useState<MapQuality>('BASE');
  // OpenStreetMap where the orienteering map isn't drawn (chosen by the buyer)
  const [osm, setOsm] = useState(false);
  // The map without a course
  const [chosenLayerId, setChosenLayerId] = useState<string>();
  const [paper, setPaper] = useState<MapPaper>('A4');
  const [chosenFrame, setChosenFrame] = useState<string>();
  const [orientation, setOrientation] = useState<MapOrientation>('PORTRAIT');
  const [scale, setScale] = useState(10000);
  const [mapTitle, setMapTitle] = useState('');
  // More may be written (e.g. pasted), but not taken further
  const mapTitleTooLong = characterCount(mapTitle) > MAP_TITLE_MAX_LENGTH;
  const [center, setCenter] = useState<{ lng: number; lat: number }>();
  const [grid, setGrid] = useState({ cols: 1, rows: 1 });
  const [copies, setCopies] = useState(1);
  // The map with running or ski tracks: the tracks, the orientation (AUTO: each page its own) and the pages around them
  const [withTracks, setWithTracks] = useState(false);
  const [trackIds, setTrackIds] = useState<string[]>([]);
  const [trackOrientation, setTrackOrientation] = useState<MapOrientationChoice>('AUTO');
  // All chosen tracks together on as few pages as possible, or one track per page
  const [trackMode, setTrackMode] = useState<TrackPagesMode>('TOGETHER');
  const [trackPages, setTrackPages] = useState<{ key: string; pages?: IMapTrackPage[] | null; error?: string }>();
  // The courses of a training package
  const [choices, setChoices] = useState<ICourseChoice[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [quote, setQuote] = useState<{ key: string; response?: IMapQuoteResponse; error?: string }>();
  const [preview, setPreview] = useState<IMapPreviewResponse>();
  const [previewError, setPreviewError] = useState<string>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [order, setOrder] = useState<IMapOrderStatus>();
  const [orderKey, setOrderKey] = useState<string>();
  const [ordering, setOrdering] = useState(false);
  const [orderError, setOrderError] = useState<string>();
  const [paying, setPaying] = useState(false);
  // A PDF, or printed by the club with the date of the training and who fetches the maps
  const [delivery, setDelivery] = useState<MapDelivery>('PDF');
  const [printInfo, setPrintInfo] = useState<IMapPrintInfo>({ date: '', name: '', phone: '', message: '' });
  // Paid with Swish or an invoice (undefined: Swish when it is on)
  const [payMethod, setPayMethod] = useState<MapPaymentMethod>();
  // The address of the invoice, at first the one of the person who is logged in
  const [invoiceEmail, setInvoiceEmail] = useState<string>();
  // The invoice is sent, it can be downloaded
  const [invoiced, setInvoiced] = useState<{ order: IMapOrderStatus; email: string; download: () => void }>();
  // The link of the mail that is sent when the invoice is paid (?order=&token=)
  const [searchParams] = useSearchParams();
  const [linkOrder, setLinkOrder] = useState<{ status?: IMapOrderStatus; error?: string }>();
  const [stored, setStored] = useState<IStoredMapOrder[]>(() => (url ? storedMapOrders(url) : []));
  // The maps of the person who is logged in, from the server (any device, any of the logins of the person)
  const loginKey = sessionModel.loggedIn ? `user${sessionModel.id}` : sessionModel.isGuest ? 'guest' : '';
  const [myMaps, setMyMaps] = useState<{ loginKey: string; orders: IStoredMapOrder[] }>();
  const [myMapsError, setMyMapsError] = useState<{ loginKey: string; error: string }>();
  const [myMapsReload, setMyMapsReload] = useState(0);

  useEffect(() => {
    globalStateModel.setGraphics(['calendar', 'event'], []);
  }, [globalStateModel]);

  const post = useCallback(
    <T,>(data: Record<string, unknown>) => PostJsonData<T>(url!, data, true, sessionModel.authorizationHeader, 1),
    [sessionModel.authorizationHeader, url]
  );

  // The frames of the club, the server tells which ones it has
  const clubFrames = clubModel.mapExport?.frames;
  const clubFrameIds = (clubFrames ?? []).map(frame => frame.id).join(',');
  useEffect(() => {
    if (!url) return;
    post<IMapExportConfigResponse>({ iType: 'CONFIG', frames: clubFrameIds ? clubFrameIds.split(',') : [] })
      .then(response => {
        if (!response) return;
        setConfig(response);
        setScale(response.defaultScale);
      })
      .catch(e => setLoadError(t('mapExport.LoadFailed', { url, error: errorText(e) })));
  }, [post, t, url, clubFrameIds]);

  const frames = config?.frames ?? [];
  const frameId = chosenFrame && frames.includes(chosenFrame) ? chosenFrame : frames[0];

  // The maps of this browser that have no person yet are saved to the person who is logged in
  useEffect(() => {
    if (!url || !loginKey) return;
    let cancelled = false;
    const browserOrders = storedMapOrders(url).map(o => ({ orderId: o.orderId, token: o.token }));
    post<IMyMapOrdersResponse>({ iType: 'MY_ORDERS', stored: browserOrders })
      .then(response => {
        if (cancelled || !response) return;
        setMyMaps({ loginKey, orders: response.orders.map(o => ({ ...o, url })) });
        setMyMapsError(undefined);
      })
      .catch(e => {
        if (!cancelled) setMyMapsError({ loginKey, error: t('mapExport.MyMapsFailed', { url, error: errorText(e) }) });
      });
    return () => {
      cancelled = true;
    };
  }, [url, loginKey, myMapsReload, post, t]);
  const accountOrders = loginKey && myMaps?.loginKey === loginKey ? myMaps.orders : undefined;
  // The maps of the person and the maps of this browser that aren't the person's, the newest first
  const purchases = useMemo(() => {
    const list = [
      ...(accountOrders ?? []).map(o => ({ ...o, onlyHere: false })),
      ...stored
        .filter(o => !accountOrders?.some(a => a.orderId === o.orderId))
        .map(o => ({ ...o, onlyHere: !!accountOrders }))
    ];
    return list.sort((a, b) => b.creDate.localeCompare(a.creDate) || b.orderId - a.orderId);
  }, [accountOrders, stored]);

  const mapPackage: IMapPackage | undefined = config?.packages.find(p => p.packageId === packageId);
  // The maps that can be bought, a package has its own
  const layers = useMemo(
    () =>
      clubModel.mapExport && clubModel.map
        ? exportLayers(clubModel.map.layers, clubModel.mapExport.layerIds, config?.layerIds)
        : [],
    [clubModel.map, clubModel.mapExport, config?.layerIds]
  );
  const layerId =
    mapPackage?.layerId ??
    (chosenLayerId && layers.some(l => l.id === chosenLayerId) ? chosenLayerId : layers[0]?.id) ??
    '';
  const layer =
    layers.find(l => l.id === layerId) ?? (clubModel.map ? findTileLayer(clubModel.map.layers, layerId) : undefined);
  const prices = mapPackage ? mapPackage.prices : config?.prices;
  const layout = config ? findLayout(config.layouts, paper, orientation, frameId) : undefined;
  const scales = useMemo(() => {
    const list = [...(config?.scales ?? [])];
    if (mapPackage && !list.includes(mapPackage.scale)) list.push(mapPackage.scale);
    return list.sort((a, b) => b - a);
  }, [config?.scales, mapPackage]);
  const baseZoom = config?.qualities.find(q => q.quality === 'BASE')?.zoom ?? 16;
  const centerLat = center?.lat ?? clubModel.map?.center[1] ?? 56;

  const steps: StepKey[] = mapPackage
    ? ['product', 'courses', 'pay', 'download']
    : ['product', 'paper', 'extent', 'pay', 'download'];
  const stepIndex = steps.indexOf(step);
  const stepTitles: Record<StepKey, string> = {
    product: t('mapExport.StepProduct'),
    courses: t('mapExport.StepCourses'),
    paper: t('mapExport.StepPaper'),
    extent: t('mapExport.StepExtent'),
    pay: t('mapExport.StepPay'),
    download: t('mapExport.StepDownload')
  };

  const withOsm = !!config?.osm && osm;
  // Printed by the club, the price per runner of the package or of the map without a course (null = not printed)
  const printOffer = (mapPackage ? mapPackage.print : config?.print) ?? null;
  const printOffered = !!printOffer && printOffer.price !== null;
  const printing = printOffered && delivery === 'PRINT';
  const printDays = printOffer?.days ?? 0;
  const deliveryRequest = printing ? { delivery: 'PRINT' as const } : {};
  // The maps of a relay course: each team on each leg, with the variants of the team (undefined for another course)
  const choiceMaps = (choice: ICourseChoice) => {
    const relay = mapPackage?.courses.find(c => c.courseId === choice.courseId)?.relay;
    return relay ? relayMaps(relay, choice.firstTeam ?? 1, choice.teams ?? 1, choice.legs ?? []) : undefined;
  };
  // The tracks that can be on the map, the chosen ones in their order
  const tracks = useMemo(() => config?.tracks ?? [], [config?.tracks]);
  const chosenTrackIds = tracks.filter(track => trackIds.includes(track.trackId)).map(track => track.trackId);
  const chosenTracks = tracks.filter(track => trackIds.includes(track.trackId));
  // The pages around the tracks on the paper in the scale (placed in the browser as the pages of a course)
  const trackKey = withTracks
    ? JSON.stringify([
        chosenTrackIds,
        trackMode,
        scale,
        paper,
        frameId,
        trackOrientation,
        config?.maxCols,
        config?.maxRows
      ])
    : undefined;
  const currentTrackPages = trackPages && trackPages.key === trackKey ? trackPages : undefined;
  useEffect(() => {
    if (!config || !trackKey || chosenTrackIds.length === 0 || !['extent', 'pay'].includes(step)) return;
    if (trackPages?.key === trackKey) return;
    let cancelled = false;
    const frameLayouts = config.layouts.filter(l => !l.frame || !frameId || l.frame === frameId);
    autoTrackPages(
      tracks,
      chosenTrackIds,
      trackMode,
      scale,
      paper,
      frameLayouts,
      { maxCols: config.maxCols, maxRows: config.maxRows, overlapMm: config.overlapMm },
      trackOrientation === 'AUTO' ? undefined : trackOrientation
    )
      .then(pages => !cancelled && setTrackPages({ key: trackKey, pages }))
      .catch(e => !cancelled && setTrackPages({ key: trackKey, error: errorText(e) }));
    return () => {
      cancelled = true;
    };
    // The key has all the choices
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, trackKey, step]);
  // The pages as rectangles in the map (as the server places them, each page in its own orientation)
  const trackPageRects = useMemo(
    () =>
      config && currentTrackPages?.pages
        ? currentTrackPages.pages.map((page, index) => {
            const pageLayout = findLayout(config.layouts, paper, page.orientation, frameId);
            const rect = pageLayout
              ? gridPages(pageLayout, scale, lngOf(page.x), latOf(page.y), 1, 1, 0)[0]
              : undefined;
            return rect ? { ...rect, index } : undefined;
          })
        : undefined,
    [config, currentTrackPages, frameId, paper, scale]
  );
  const mapPageCount = withTracks ? (currentTrackPages?.pages?.length ?? 0) : grid.cols * grid.rows;

  const request: IMapOrderRequest | undefined = mapPackage
    ? choices.length > 0
      ? {
          quality,
          osm: withOsm,
          ...deliveryRequest,
          items: choices.map(choice => {
            const maps = choiceMaps(choice);
            return {
              layerId: mapPackage.layerId,
              packageId: mapPackage.packageId,
              courseId: choice.courseId,
              paper: choice.paper,
              orientation: choice.orientation,
              scale: choice.scale,
              // A relay course: one print of each map
              copies: maps ? Math.max(1, maps.length) : choice.copies,
              mapTitle: '',
              frame: frameId,
              ...(maps ? { relay: { maps } } : {})
            };
          })
        }
      : undefined
    : withTracks
      ? currentTrackPages?.pages
        ? {
            quality,
            osm: withOsm,
            ...deliveryRequest,
            items: [
              {
                layerId,
                packageId: null,
                courseId: null,
                paper,
                orientation: trackOrientation,
                scale,
                copies,
                mapTitle,
                frame: frameId,
                trackIds: chosenTrackIds,
                trackPages: currentTrackPages.pages
              }
            ]
          }
        : undefined
      : center
        ? {
            quality,
            osm: withOsm,
            ...deliveryRequest,
            items: [
              {
                layerId,
                packageId: null,
                courseId: null,
                paper,
                orientation,
                scale,
                lng: center.lng,
                lat: center.lat,
                cols: grid.cols,
                rows: grid.rows,
                copies,
                mapTitle,
                frame: frameId
              }
            ]
          }
        : undefined;
  const requestKey = request ? JSON.stringify(request) : undefined;

  // What the server says (pages, price, the map in the quality) a moment after a change
  useEffect(() => {
    if (!request || !requestKey || !['extent', 'courses', 'pay'].includes(step)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      post<IMapQuoteResponse>({ ...request, iType: 'QUOTE' })
        .then(response => !cancelled && setQuote({ key: requestKey, response }))
        .catch(e => !cancelled && setQuote({ key: requestKey, error: errorText(e) }));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // The request as a key, a new object every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, requestKey]);
  const currentQuote = quote && quote.key === requestKey ? quote : undefined;
  // Paid with an invoice instead of Swish: not free, not an administrator, the server can mail the invoice
  const quoteAmount = currentQuote?.response?.amount;
  const invoicePossible = !!config?.invoiceEnabled && quoteAmount !== undefined && quoteAmount > 0;
  const byInvoice = invoicePossible && (payMethod === 'INVOICE' || !config?.swishEnabled);
  const email = (invoiceEmail ?? config?.buyerEmail ?? '').trim();
  const emailValid = email.length <= 128 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email);
  // What is missing of the order of printed maps
  const printProblem = printing ? printInfoProblem(printInfo, printDays) : undefined;
  // An order is paid in one way, an invoice to one address, printed maps to one date and contact
  const printKey = requestKey && printing ? `${JSON.stringify(printInfo)} ${requestKey}` : requestKey;
  const payKey = printKey && byInvoice ? `INVOICE ${email} ${printKey}` : printKey;
  // With the order: the date and the contact of the printed maps
  const printRequest = printing
    ? { print: { ...printInfo, name: printInfo.name.trim(), phone: printInfo.phone.trim() } }
    : {};
  const quoteOk =
    !!currentQuote?.response &&
    currentQuote.response.items.length > 0 &&
    currentQuote.response.items.every(item => !item.error);

  const goTo = (key: StepKey) => {
    if (key === 'extent' && !center) {
      const lngLat = clubModel.map?.center ?? [0, 0];
      setCenter({ lng: lngLat[0], lat: lngLat[1] });
    }
    setStep(key);
  };
  const next = () => goTo(steps[stepIndex + 1]);
  const back = () => goTo(steps[stepIndex - 1]);
  const restart = () => {
    setStep('product');
    setPackageId(undefined);
    setWithTracks(false);
    setChoices([]);
    setCenter(undefined);
    setGrid({ cols: 1, rows: 1 });
    setCopies(1);
    setPreview(undefined);
    setOrder(undefined);
    setOrderKey(undefined);
    setOrderError(undefined);
    setInvoiced(undefined);
    setLinkOrder(undefined);
    setDelivery('PDF');
  };

  const chooseProduct = (id: number | null, onTracks = false) => {
    const newPackage = config?.packages.find(p => p.packageId === id);
    setPackageId(id);
    setWithTracks(!newPackage && onTracks);
    setChoices([]);
    setCenter(undefined);
    setGrid({ cols: 1, rows: 1 });
    setScale(newPackage ? newPackage.scale : (config?.defaultScale ?? 10000));
    setStep(newPackage ? 'courses' : 'paper');
  };

  const addChoice = (choice: Omit<ICourseChoice, 'key'>) => {
    setChoices(old => [...old, { ...choice, key: nextKey }]);
    setNextKey(key => key + 1);
  };
  const changeChoice = (key: number, values: Partial<ICourseChoice>) =>
    setChoices(old =>
      old.map(choice => {
        if (choice.key !== key) return choice;
        const changed = { ...choice, ...values };
        // A paper the course is sold on in the scale
        const course = mapPackage?.courses.find(c => c.courseId === changed.courseId);
        const papers = coursePapers(course, changed.scale);
        return papers.includes(changed.paper) ? changed : { ...changed, paper: papers[0] ?? changed.paper };
      })
    );
  // The scales and papers of a course with layouts (OCAD, the admin has placed the pages), else all
  const courseScales = (course?: IMapCourse) =>
    course?.layouts?.length ? [...new Set(course.layouts.map(l => l.scale))].sort((a, b) => b - a) : scales;
  const coursePapers = (course: IMapCourse | undefined, forScale: number) =>
    course?.layouts?.length
      ? mapPapers.filter(p => course.layouts!.some(l => l.scale === forScale && l.paper === p))
      : mapPapers;
  // A new choice of the course: the scale of the package (else the first one of the course), A4 when it is sold
  const newCourseChoice = (course: IMapCourse, packageScale: number): Omit<ICourseChoice, 'key'> => {
    const courseScaleList = courseScales(course);
    const scale = courseScaleList.includes(packageScale) ? packageScale : (courseScaleList[0] ?? packageScale);
    const papers = coursePapers(course, scale);
    return {
      courseId: course.courseId,
      paper: papers.includes('A4') ? 'A4' : (papers[0] ?? 'A4'),
      orientation: 'AUTO',
      scale,
      copies: 1,
      // A relay course: all legs of team 1
      ...(course.relay
        ? { legs: Array.from({ length: course.relay.legs }, (_, i) => i + 1), firstTeam: 1, teams: 1 }
        : {})
    };
  };

  // The preview when paying, made again (a little later) when something changes
  useEffect(() => {
    if (step !== 'pay' || !request) return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        setPreviewLoading(true);
        setPreviewError(undefined);
        post<IMapPreviewResponse>({ ...request, iType: 'PREVIEW' })
          .then(response => !cancelled && setPreview(response))
          .catch(e => !cancelled && setPreviewError(t('mapExport.PreviewFailed', { error: errorText(e) })))
          .finally(() => !cancelled && setPreviewLoading(false));
      },
      preview ? 700 : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // The request as a key, a new object every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, requestKey]);

  const slides = useMemo(
    (): IPreviewSlide[] =>
      preview?.items.flatMap(item =>
        item.pages.map((svg, index) => ({
          svg,
          landscape: item.pageLandscape?.[index] ?? item.landscape,
          label:
            item.pages.length > 1
              ? `${item.title} – ${t('mapExport.PageOf', { page: index + 1, count: item.pages.length })}`
              : item.title
        }))
      ) ?? [],
    [preview, t]
  );

  const paid = useCallback(
    (status: IMapOrderStatus) => {
      // Printed maps aren't the buyer's to download
      if (url && status.delivery !== 'PRINT') {
        storeMapOrder({
          url,
          orderId: status.orderId,
          orderCode: status.orderCode,
          token: status.token,
          title: status.title,
          pages: status.pages,
          creDate: status.creDate
        });
        setStored(storedMapOrders(url));
        // The new map is the person's too
        setMyMapsReload(n => n + 1);
      }
      setOrder(status);
      setInvoiced(undefined);
      setStep('download');
    },
    [url]
  );

  // Paid with Swish, or (an administrator, asAdmin) taken without paying
  const onPay = (asAdmin = false) => {
    if (!request) return;
    setOrderError(undefined);
    // The same order again when nothing is changed (e.g. the payment was cancelled)
    if (!asAdmin && order && orderKey === payKey && order.status === 'UNPAID') {
      setPaying(true);
      return;
    }
    setOrdering(true);
    post<IMapOrderStatus>({ ...request, ...printRequest, iType: 'ORDER', asAdmin })
      .then(response => {
        if (!response) return;
        setOrder(response);
        setOrderKey(payKey);
        if (response.status === 'FREE' || response.status === 'ADMIN') paid(response);
        else setPaying(true);
      })
      .catch(e => setOrderError(t('mapExport.OrderFailed', { error: errorText(e) })))
      .finally(() => setOrdering(false));
  };

  const onPaymentClosed = () => {
    setPaying(false);
    if (!order) return;
    post<IMapOrderStatus>({ iType: 'ORDER_STATUS', orderId: order.orderId, token: order.token })
      .then(status => {
        if (status && status.status !== 'UNPAID') paid(status);
        else if (status) setOrder(status);
      })
      .catch(e => setOrderError(errorText(e)));
  };

  // The order is made, the browser makes the invoice (with the preview of the maps) and the server mails it
  const onInvoice = async () => {
    if (!request || !emailValid) return;
    setOrderError(undefined);
    setOrdering(true);
    try {
      // The same order again when its invoice couldn't be sent
      let status =
        order &&
        orderKey === payKey &&
        order.paymentMethod === 'INVOICE' &&
        order.status === 'UNPAID' &&
        !order.invoiceSentDate
          ? order
          : undefined;
      if (!status) {
        status = await post<IMapOrderStatus>({
          ...request,
          ...printRequest,
          iType: 'ORDER',
          asAdmin: false,
          paymentMethod: 'INVOICE',
          email,
          dueDays: clubModel.invoice.daysToDueDate
        });
        if (!status) return;
        setOrder(status);
        setOrderKey(payKey);
      }
      // E.g. free after all
      if (status.status !== 'UNPAID') {
        paid(status);
        return;
      }
      const pdf = await getMapInvoicePdf(
        clubModel.corsProxy ?? '',
        clubModel.logo.url,
        clubModel.clubInfo,
        clubModel.invoice,
        {
          orderCode: status.orderCode,
          title: status.title,
          invoiceDate: dayjs(status.creDate),
          dueDate: status.invoiceDueDate
            ? dayjs(status.invoiceDueDate)
            : dayjs(status.creDate).add(clubModel.invoice.daysToDueDate, 'day'),
          rows: status.items.map(item => ({
            description:
              item.pages > 1 ? `${item.title} (${t('mapExport.PageCount', { count: item.pages })})` : item.title,
            numberOf: item.copies,
            amount: item.amount
          })),
          pages: slides
        }
      );
      await post({ iType: 'SEND_INVOICE', orderId: status.orderId, token: status.token, pdf: pdf.base64 });
      setInvoiced({ order: status, email, download: pdf.download });
      setStep('download');
    } catch (e) {
      setOrderError(t('mapExport.InvoiceFailed', { error: errorText(e) }));
    } finally {
      setOrdering(false);
    }
  };

  // The link of the mail when the invoice is paid: the maps are downloaded here
  const linkOrderId = Number(searchParams.get('order')) || 0;
  const linkToken = searchParams.get('token') ?? '';
  const linkHandled = useRef<string>(undefined);
  useEffect(() => {
    if (!url || !linkOrderId || !linkToken || linkHandled.current === `${linkOrderId} ${linkToken}`) return;
    let cancelled = false;
    post<IMapOrderStatus>({ iType: 'ORDER_STATUS', orderId: linkOrderId, token: linkToken })
      .then(status => {
        if (cancelled || !status) return;
        // Once, not again when somebody logs in
        linkHandled.current = `${linkOrderId} ${linkToken}`;
        // The responsible of printed maps downloads before the invoice is paid
        if (status.downloadable ?? status.status !== 'UNPAID') paid(status);
        else setLinkOrder({ status });
      })
      .catch(e => !cancelled && setLinkOrder({ error: t('mapExport.LinkFailed', { error: errorText(e) }) }));
    return () => {
      cancelled = true;
    };
  }, [url, linkOrderId, linkToken, post, paid, t]);

  const openStored = (storedOrder: IStoredMapOrder) => {
    post<IMapOrderStatus>({ iType: 'ORDER_STATUS', orderId: storedOrder.orderId, token: storedOrder.token })
      .then(status => {
        if (!status) return;
        setOrder(status);
        setStep('download');
      })
      .catch(e => setOrderError(errorText(e)));
  };

  if (!url) return <Alert showIcon type="info" title={t('mapExport.NotConfigured')} />;
  if (loadError) return <Alert showIcon type="error" title={loadError} />;
  if (!config || !prices) return <Spin size="large" style={{ display: 'block', margin: '48px auto' }} />;

  const priceText = (productPrices: typeof prices) => {
    const lowest = lowestPrice(productPrices);
    return lowest === undefined
      ? t('mapExport.NotForSale')
      : lowest === 0
        ? t('mapExport.Free')
        : t('mapExport.PriceFrom', { price: formatMoney(lowest) });
  };

  const qualityZoom = (q: MapQuality) => config.qualities.find(x => x.quality === q)?.zoom ?? 16;

  // When the maps are drawn (the areas of the administrator), per map when the club sells more than one
  const layerTitle = (id: string) => layers.find(l => l.id === id)?.title ?? id;
  const layerYears = (config.mapYears ?? []).filter(y => layers.length === 0 || layers.some(l => l.id === y.layerId));
  // The years, and under them how much of the area is newer than the break year
  const yearsLines = (lines: { text: string; note?: string }[]) =>
    lines.map(line => (
      <YearsLine key={line.text}>
        <CalendarOutlined />
        <span>
          {line.text}
          {line.note ? (
            <>
              <br />
              <YearsNote>{line.note}</YearsNote>
            </>
          ) : null}
        </span>
      </YearsLine>
    ));
  const yearsText = (years: IMapYears, map?: string) => {
    const [key, values] = drawnYearsText(years, map);
    return t(key, values);
  };
  const newerNote = (years: IMapLayerYears) =>
    config.oldPrices && years.newerPercent !== undefined && years.newerPercent !== null
      ? t('mapExport.NewerShare', {
          percent: formatAreaPercent(years.newerPercent),
          year: config.oldPrices.breakYear
        })
      : undefined;
  const oneMap = layerYears.length === 1 && layers.length <= 1;
  const mapYearsTexts = layerYears.map(y => ({
    text: yearsText(y, oneMap ? undefined : layerTitle(y.layerId)),
    note: newerNote(y)
  }));
  const oldPrices = config.oldPrices ?? undefined;
  const oldLowest = oldPrices ? lowestOldPrice(config.prices, oldPrices.prices) : undefined;
  const chooseButton = (
    <Button type="primary" icon={<RightOutlined />} iconPlacement="end">
      {t('mapExport.Choose')}
    </Button>
  );

  const productStep = (
    <>
      <ProductCards>
        <Row gutter={[12, 12]}>
          <Col xs={24} sm={12} lg={8}>
            <ProductCard
              $selected={packageId === null && !withTracks}
              title={
                <Space>
                  <EnvironmentOutlined />
                  {t('mapExport.MapOnly')}
                </Space>
              }
              onClick={() => chooseProduct(null)}
            >
              <Typography.Text>{t('mapExport.MapOnlyInfo')}</Typography.Text>
              {yearsLines(mapYearsTexts)}
              <CardFooter>
                <Space vertical size={0}>
                  <Typography.Text strong>{priceText(config.prices)}</Typography.Text>
                  {oldPrices && oldLowest !== undefined ? (
                    <Typography.Text type="secondary">
                      {t('mapExport.OldPriceFrom', {
                        year: oldPrices.breakYear,
                        price: oldLowest === 0 ? t('mapExport.Free') : formatMoney(oldLowest)
                      })}
                    </Typography.Text>
                  ) : null}
                </Space>
                {chooseButton}
              </CardFooter>
            </ProductCard>
          </Col>
          {tracks.length > 0 ? (
            <Col xs={24} sm={12} lg={8}>
              <ProductCard
                $selected={packageId === null && withTracks}
                title={
                  <Space>
                    <NodeIndexOutlined />
                    {t('mapExport.MapWithTracks')}
                  </Space>
                }
                onClick={() => chooseProduct(null, true)}
              >
                <Typography.Text>{t('mapExport.MapWithTracksInfo')}</Typography.Text>
                <Typography.Text type="secondary">
                  {t('mapExport.TrackCount', { count: tracks.length })}
                  {' · '}
                  {[...new Set(tracks.map(track => track.trackCenter).filter(center => center))].join(', ')}
                </Typography.Text>
                <CardFooter>
                  <Typography.Text strong>{priceText(config.prices)}</Typography.Text>
                  {chooseButton}
                </CardFooter>
              </ProductCard>
            </Col>
          ) : null}
        </Row>
        {/* The packages under a heading per group: training packages and older ranking events */}
        {mapPackageGroups.map(group => {
          const groupPackages = config.packages.filter(p => (p.group ?? 'TRAINING') === group);
          if (groupPackages.length === 0) return null;
          return (
            <div key={group}>
              <Typography.Title level={5} style={{ marginTop: 16 }}>
                {t(`mapExport.PackageGroup${group}`)}
              </Typography.Title>
              <Row gutter={[12, 12]}>
                {groupPackages.map(p => (
                  <Col key={p.packageId} xs={24} sm={12} lg={8}>
                    <ProductCard
                      $selected={packageId === p.packageId}
                      title={p.title}
                      extra={<Tag>{t(`mapExport.PackageTag${group}`)}</Tag>}
                      onClick={() => chooseProduct(p.packageId)}
                    >
                      {p.description ? <Typography.Text>{p.description}</Typography.Text> : null}
                      <Typography.Text type="secondary">
                        {t('mapExport.Courses', { count: p.courses.length })} · {formatScales(packageScales(p))}
                      </Typography.Text>
                      {p.years ? yearsLines([{ text: yearsText(p.years) }]) : null}
                      <CardFooter>
                        <Typography.Text strong>{priceText(p.prices)}</Typography.Text>
                        {chooseButton}
                      </CardFooter>
                    </ProductCard>
                  </Col>
                ))}
              </Row>
            </div>
          );
        })}
      </ProductCards>
      {purchases.length > 0 || (myMapsError && myMapsError.loginKey === loginKey) ? (
        <>
          <Typography.Title level={5} style={{ marginTop: 24 }}>
            {accountOrders ? t('mapExport.MyMaps') : t('mapExport.MyPurchases')}
          </Typography.Title>
          <Typography.Paragraph type="secondary">
            {accountOrders ? t('mapExport.MyMapsInfo') : loginKey ? null : t('mapExport.MyPurchasesLoginHint')}
          </Typography.Paragraph>
          {myMapsError && myMapsError.loginKey === loginKey ? (
            <Alert showIcon type="warning" title={myMapsError.error} style={{ marginBottom: 8 }} />
          ) : null}
          {orderError ? <Alert showIcon type="error" title={orderError} /> : null}
          <Rows>
            {purchases.map(item => (
              <RowItem key={item.orderId}>
                <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                  <Typography.Text strong>
                    {item.orderCode} · {item.creDate.substring(0, 10)}
                  </Typography.Text>
                  {item.onlyHere ? <Tag style={{ marginLeft: 8 }}>{t('mapExport.OnlyThisDevice')}</Tag> : null}
                  <br />
                  <Typography.Text type="secondary">{item.title}</Typography.Text>
                </div>
                <Button size="small" icon={<DownloadOutlined />} onClick={() => openStored(item)}>
                  {t('mapExport.Download')}
                </Button>
                {/* A map of the person stays on the server, only the list of this browser can be shortened */}
                {stored.some(o => o.orderId === item.orderId) &&
                !accountOrders?.some(o => o.orderId === item.orderId) ? (
                  <Button
                    size="small"
                    type="text"
                    icon={<DeleteOutlined />}
                    aria-label={t('mapExport.RemovePurchase')}
                    title={t('mapExport.RemovePurchase')}
                    onClick={() => {
                      removeStoredMapOrder(url, item.orderId);
                      setStored(storedMapOrders(url));
                    }}
                  />
                ) : null}
              </RowItem>
            ))}
          </Rows>
        </>
      ) : null}
    </>
  );

  // The same piece of the map in the zoom level of each quality, to compare
  const example = config.examples?.find(e => e.layerId === layerId);
  const qualityExamples = (forScale: number, forPaper?: MapPaper) =>
    example ? (
      <QualityExamples
        url={url}
        version={config.exampleVersion}
        example={example}
        scale={forScale}
        qualities={mapQualities.map(q => ({
          quality: q,
          label: t(`mapExport.Quality${q}`),
          zoom: effectiveZoom(qualityZoom(q), baseZoom, forScale, centerLat),
          disabled: forPaper ? !prices[q][forPaper].available : false
        }))}
        selected={quality}
        onSelect={setQuality}
      />
    ) : null;

  // OpenStreetMap where the orienteering map isn't drawn, when the server has it
  const osmChoice = config.osm ? (
    <Checkbox checked={osm} onChange={e => setOsm(e.target.checked)}>
      <Typography.Text strong>{t('mapExport.Osm')}</Typography.Text>
      <br />
      <Typography.Text type="secondary">{t('mapExport.OsmInfo')}</Typography.Text>
    </Checkbox>
  ) : null;

  // The frame of the map, when the club has more than one: a page of each frame over the map, click one to choose it
  const frameChoice =
    frames.length > 1 ? (
      <FrameExamples
        url={url}
        version={config.exampleVersion}
        layerId={layerId}
        frames={frames.map(id => ({ id, label: frameName(clubFrames, id, i18n.language) }))}
        selected={frameId}
        onSelect={setChosenFrame}
      />
    ) : null;

  // The size of a page, and how much of the map is vector graphics (the OCAD maps), the rest PNG tiles
  const estimateText = (estimate: IPageEstimate) => {
    const mb = formatMegabytes(estimate.megabytes, i18n.language);
    if (estimate.vectorShare <= 0) return t('mapExport.PageSize', { mb });
    if (estimate.vectorShare >= 0.995) return t('mapExport.PageSizeAllVectors', { mb });
    return t('mapExport.PageSizeVectors', { mb, percent: Math.max(1, Math.round(estimate.vectorShare * 100)) });
  };

  // About how large a page of the PDF is, where the page is (the vector maps are smaller): the given place, else the
  // first course of the package that the server has placed or that has an extent, else the middle of the map
  const vectors = config.vectors?.find(v => v.layerId === layerId);
  const placedQuote = currentQuote?.response?.items.find(item => item.lng !== undefined && item.lat !== undefined);
  const courseExtent = mapPackage?.courses.find(course => course.extent)?.extent;
  const defaultPlace = mapPackage
    ? placedQuote?.lng !== undefined && placedQuote.lat !== undefined
      ? { lng: placedQuote.lng, lat: placedQuote.lat }
      : courseExtent
        ? { lng: (courseExtent.xmin + courseExtent.xmax) / 2, lat: (courseExtent.ymin + courseExtent.ymax) / 2 }
        : undefined
    : withTracks
      ? currentTrackPages?.pages?.length
        ? { lng: lngOf(currentTrackPages.pages[0].x), lat: latOf(currentTrackPages.pages[0].y) }
        : undefined
      : center;
  const pageSize = (
    forPaper: MapPaper,
    forOrientation: MapOrientation,
    zoom: number,
    forScale: number,
    place: { lng: number; lat: number } | undefined = defaultPlace
  ) => {
    const forLayout = findLayout(config.layouts, forPaper, forOrientation, frameId);
    if (!forLayout) return '';
    const lng = place?.lng ?? clubModel.map?.center[0];
    const lat = place?.lat ?? centerLat;
    return estimateText(pageEstimate(forLayout, zoom, forScale, lat, lng, vectors));
  };

  const qualityChoice = (forScale: number, forPaper: MapPaper) => (
    <Radio.Group value={quality} style={{ width: '100%' }} onChange={e => setQuality(e.target.value)}>
      <Space vertical style={{ width: '100%' }}>
        {mapQualities.map(q => {
          const used = effectiveZoom(qualityZoom(q), baseZoom, forScale, centerLat);
          return (
            <Radio key={q} value={q}>
              <Typography.Text strong>{t(`mapExport.Quality${q}`)}</Typography.Text>{' '}
              <Typography.Text type="secondary">
                {t('mapExport.QualityInfo', {
                  zoom: used,
                  dpi: sharpnessDpi(used, forScale, centerLat),
                  scale: formatScale(forScale)
                })}
              </Typography.Text>
              <br />
              <Typography.Text>{`${forPaper} · ${pageSize(forPaper, 'PORTRAIT', used, forScale)}`}</Typography.Text>
            </Radio>
          );
        })}
      </Space>
    </Radio.Group>
  );

  const choiceCard = (choice: ICourseChoice, index: number) => {
    const course = mapPackage?.courses.find(c => c.courseId === choice.courseId);
    const quoteItem = currentQuote?.response?.items[index];
    // A relay course: a map of each team on each leg, each with the pages of the course
    const relay = course?.relay;
    const mapCount = relay ? (choiceMaps(choice)?.length ?? 0) : 1;
    const maxTeams = Math.max(1, Math.floor(config.maxCopies / Math.max(1, choice.legs?.length ?? 1)));
    // A course costs the same however many pages it gets (map exchanges, or it doesn't fit on one page)
    const pagesOfMap = quoteItem && !quoteItem.error ? Math.round((quoteItem.pages ?? 1) / Math.max(1, mapCount)) : 1;
    const extraPages = pagesOfMap > 1;
    // The next larger scale (more detail) that the course doesn't have yet, else a smaller one
    const choiceScales = courseScales(course);
    // The orientation is the one of the layout when the admin has placed the pages
    const hasLayouts = !!course?.layouts?.length;
    const scaleIndex = choiceScales.indexOf(choice.scale);
    const otherScale = [
      ...choiceScales.slice(scaleIndex + 1),
      ...choiceScales.slice(0, Math.max(0, scaleIndex)).reverse()
    ].find(s => !choices.some(c => c.courseId === choice.courseId && c.scale === s));
    return (
      <ChoiceCard key={choice.key} $error={!!quoteItem?.error}>
        <Space wrap size={[8, 4]} style={{ marginBottom: 6 }}>
          <Typography.Text strong>{course?.name}</Typography.Text>
          {course?.difficulty ? <DifficultyLabel difficulty={course.difficulty} /> : null}
          {course ? <Typography.Text type="secondary">{courseFacts(course)}</Typography.Text> : null}
        </Space>
        <Space wrap size={[8, 8]}>
          <Select<MapPaper>
            aria-label={t('mapExport.Paper')}
            value={choice.paper}
            style={{ width: 72 }}
            options={coursePapers(course, choice.scale).map(p => ({ value: p, label: p }))}
            onChange={value => changeChoice(choice.key, { paper: value })}
          />
          {hasLayouts ? null : (
            <Select<MapOrientationChoice>
              aria-label={t('mapExport.Orientation')}
              value={choice.orientation}
              style={{ width: 150 }}
              options={(['AUTO', ...mapOrientations] as MapOrientationChoice[]).map(o => ({
                value: o,
                label: t(`mapExport.${o}`)
              }))}
              onChange={value => changeChoice(choice.key, { orientation: value })}
            />
          )}
          <Select<number>
            aria-label={t('mapExport.Scale')}
            value={choice.scale}
            style={{ width: 110 }}
            options={choiceScales.map(s => ({ value: s, label: formatScale(s) }))}
            onChange={value => changeChoice(choice.key, { scale: value })}
          />
          {relay ? null : (
            <InputNumber
              aria-label={t('mapExport.Copies')}
              min={1}
              max={config.maxCopies}
              value={choice.copies}
              prefix={t('mapExport.CopiesShort')}
              style={{ width: 120 }}
              onChange={value =>
                changeChoice(choice.key, { copies: Math.max(1, Math.min(config.maxCopies, Number(value) || 1)) })
              }
            />
          )}
          {otherScale ? (
            <Button
              icon={<CopyOutlined />}
              aria-label={t('mapExport.SameCourseOtherScale')}
              title={t('mapExport.SameCourseOtherScale')}
              onClick={() => {
                const papers = coursePapers(course, otherScale);
                addChoice({
                  ...choice,
                  scale: otherScale,
                  paper: papers.includes(choice.paper) ? choice.paper : (papers[0] ?? choice.paper)
                });
              }}
            >
              {isMobile ? null : t('mapExport.SameCourseOtherScale')}
            </Button>
          ) : null}
          <Button
            danger
            type="text"
            icon={<DeleteOutlined />}
            aria-label={t('mapExport.Remove')}
            title={t('mapExport.Remove')}
            onClick={() => setChoices(old => old.filter(c => c.key !== choice.key))}
          />
        </Space>
        {relay ? (
          <Space vertical size={4} style={{ marginTop: 8, width: '100%' }}>
            <Space wrap size={[8, 4]}>
              <Typography.Text>{t('mapExport.RelayLegs')}</Typography.Text>
              <Checkbox.Group
                value={choice.legs ?? []}
                options={Array.from({ length: relay.legs }, (_, i) => ({
                  value: i + 1,
                  label: t('mapExport.RelayLeg', { leg: i + 1 })
                }))}
                onChange={values => {
                  const legs = (values as number[]).sort((a, b) => a - b);
                  const most = Math.max(1, Math.floor(config.maxCopies / Math.max(1, legs.length)));
                  changeChoice(choice.key, { legs, teams: Math.min(choice.teams ?? 1, most) });
                }}
              />
            </Space>
            <Space wrap size={[8, 8]}>
              <InputNumber
                aria-label={t('mapExport.FirstTeam')}
                min={1}
                max={9999}
                precision={0}
                value={choice.firstTeam ?? 1}
                prefix={t('mapExport.FirstTeam')}
                style={{ width: 150 }}
                onChange={value =>
                  changeChoice(choice.key, { firstTeam: Math.max(1, Math.min(9999, Number(value) || 1)) })
                }
              />
              <InputNumber
                aria-label={t('mapExport.TeamCount')}
                min={1}
                max={maxTeams}
                precision={0}
                value={choice.teams ?? 1}
                prefix={t('mapExport.TeamCount')}
                style={{ width: 150 }}
                onChange={value =>
                  changeChoice(choice.key, { teams: Math.max(1, Math.min(maxTeams, Number(value) || 1)) })
                }
              />
              <Typography.Text strong>{t('mapExport.RelayMapCount', { count: mapCount })}</Typography.Text>
            </Space>
            <Typography.Text type="secondary">{t('mapExport.RelayInfo')}</Typography.Text>
          </Space>
        ) : null}
        <div style={{ marginTop: 6 }}>
          {!quoteItem ? (
            <Space>
              <Spin size="small" />
              <Typography.Text type="secondary">{t('mapExport.Checking')}</Typography.Text>
            </Space>
          ) : quoteItem.error ? (
            <Typography.Text type="danger">{quoteItem.error}</Typography.Text>
          ) : (
            <Space wrap size={[8, 4]}>
              <Tag>{t('mapExport.PageCount', { count: extraPages ? pagesOfMap : 1 })}</Tag>
              {relay ? <Tag>{t('mapExport.RelayMapCount', { count: mapCount })}</Tag> : null}
              <Typography.Text type="secondary">
                {quoteItem.orientation ? t(`mapExport.${quoteItem.orientation}`) : ''}
              </Typography.Text>
              <Typography.Text strong>{formatMoney(quoteItem.amount ?? 0)}</Typography.Text>
              <Typography.Text type="secondary">
                {pageSize(
                  choice.paper,
                  quoteItem.orientation ?? 'PORTRAIT',
                  quoteItem.zoom ?? effectiveZoom(qualityZoom(quality), baseZoom, choice.scale, centerLat),
                  choice.scale,
                  quoteItem.lng !== undefined && quoteItem.lat !== undefined
                    ? { lng: quoteItem.lng, lat: quoteItem.lat }
                    : undefined
                )}
              </Typography.Text>
            </Space>
          )}
        </div>
      </ChoiceCard>
    );
  };

  const coursesStep = mapPackage ? (
    mapPackage.courses.length === 0 ? (
      <Empty description={t('mapExport.NoCourses')} />
    ) : (
      <Row gutter={[24, 16]}>
        <Col xs={24} lg={10}>
          {frameChoice ? (
            <>
              <Typography.Title level={5}>{t('mapExport.Frame')}</Typography.Title>
              <div style={{ marginBottom: 16 }}>{frameChoice}</div>
            </>
          ) : null}
          <Typography.Title level={5}>{t('mapExport.Quality')}</Typography.Title>
          {qualityChoice(choices[0]?.scale ?? mapPackage.scale, choices[0]?.paper ?? 'A4')}
          {qualityExamples(choices[0]?.scale ?? mapPackage.scale)}
          {osmChoice ? <div style={{ marginTop: 12 }}>{osmChoice}</div> : null}
          <Typography.Title level={5} style={{ marginTop: 16 }}>
            {t('mapExport.ChooseCourses')}
          </Typography.Title>
          <Typography.Paragraph type="secondary">{t('mapExport.ChooseCoursesInfo')}</Typography.Paragraph>
          <Rows>
            {mapPackage.courses.map(c => (
              <RowItem key={c.courseId}>
                <Space wrap size={[8, 0]} style={{ flex: '1 1 180px' }}>
                  <Typography.Text strong>{c.name}</Typography.Text>
                  {c.difficulty ? <DifficultyLabel difficulty={c.difficulty} /> : null}
                  <Typography.Text type="secondary">{courseFacts(c)}</Typography.Text>
                </Space>
                <Button
                  size="small"
                  icon={<PlusOutlined />}
                  onClick={() => addChoice(newCourseChoice(c, mapPackage.scale))}
                >
                  {t('mapExport.AddCourse')}
                </Button>
              </RowItem>
            ))}
          </Rows>
        </Col>
        <Col xs={24} lg={14}>
          <Typography.Title level={5}>{t('mapExport.Choices')}</Typography.Title>
          {choices.length === 0 ? (
            <Typography.Text type="secondary">{t('mapExport.NoChoices')}</Typography.Text>
          ) : (
            <>
              {choices.map(choiceCard)}
              {currentQuote?.error ? <Alert showIcon type="error" title={currentQuote.error} /> : null}
              <Typography.Title level={4} style={{ marginTop: 8 }}>
                {t('mapExport.Total')}:{' '}
                {currentQuote?.response ? formatMoney(currentQuote.response.amount) : <Spin size="small" />}
              </Typography.Title>
              <Typography.Text type="secondary">{t('mapExport.CopiesInfoItems')}</Typography.Text>
            </>
          )}
        </Col>
      </Row>
    )
  ) : null;

  const paperPrice = (forPaper: MapPaper, forQuality: MapQuality) => {
    const price = prices[forQuality][forPaper];
    if (!price.available) return t('mapExport.NotForSale');
    return t('mapExport.PricePerPage', { base: formatMoney(price.base), copy: formatMoney(price.copy) });
  };
  // A page with mostly maps up to the break year (the map without a course)
  const oldPaperPrice = (forPaper: MapPaper, forQuality: MapQuality) => {
    const price = oldPrices?.prices[forQuality][forPaper];
    if (!oldPrices || !price || !prices[forQuality][forPaper].available) return null;
    return t('mapExport.OldPricePerPage', {
      year: oldPrices.breakYear,
      percent: oldPrices.newMinPercent ?? mapExportNewMinPercent,
      base: formatMoney(price.base),
      copy: formatMoney(price.copy)
    });
  };

  // The tracks of each track centre, a centre can be chosen at once
  const trackChoice = withTracks ? (
    <Form.Item label={t('mapExport.ChooseTracks')} extra={t('mapExport.ChooseTracksInfo')}>
      <Rows>
        {trackGroups(
          tracks,
          tracks.map(track => track.trackId)
        ).map(group => {
          const ids = group.map(track => track.trackId);
          const chosen = ids.filter(id => trackIds.includes(id)).length;
          return (
            <RowItem key={group[0].trackCenter} style={{ display: 'block' }}>
              <Checkbox
                checked={chosen === ids.length}
                indeterminate={chosen > 0 && chosen < ids.length}
                onChange={e =>
                  setTrackIds(old =>
                    e.target.checked
                      ? [...old.filter(id => !ids.includes(id)), ...ids]
                      : old.filter(id => !ids.includes(id))
                  )
                }
              >
                <Typography.Text strong>{group[0].trackCenter || t('mapExport.Tracks')}</Typography.Text>
              </Checkbox>
              <div style={{ paddingLeft: 24 }}>
                {group.map(track => (
                  <div key={track.trackId}>
                    <Checkbox
                      checked={trackIds.includes(track.trackId)}
                      onChange={e =>
                        setTrackIds(old =>
                          e.target.checked ? [...old, track.trackId] : old.filter(id => id !== track.trackId)
                        )
                      }
                    >
                      <Space size={6}>
                        <TrackSymbol track={track} />
                        <TrackLines $color={track.color} />
                        <span>{track.name}</span>
                        <Typography.Text type="secondary">{trackKm(track.length)}</Typography.Text>
                      </Space>
                    </Checkbox>
                  </div>
                ))}
              </div>
            </RowItem>
          );
        })}
      </Rows>
    </Form.Item>
  ) : null;

  const paperStep = (
    <Form layout="vertical" style={{ maxWidth: 640 }}>
      {trackChoice}
      {withTracks ? (
        <Form.Item label={t('mapExport.TrackPages')}>
          <Radio.Group value={trackMode} onChange={e => setTrackMode(e.target.value as TrackPagesMode)}>
            <Space vertical size={4}>
              <Radio value="TOGETHER">{t('mapExport.TracksTogether')}</Radio>
              <Radio value="EACH">{t('mapExport.TrackPerPage')}</Radio>
            </Space>
          </Radio.Group>
        </Form.Item>
      ) : null}
      {layers.length > 1 ? (
        <Form.Item label={t('mapExport.Map')}>
          <Radio.Group value={layerId} onChange={e => setChosenLayerId(e.target.value)}>
            <Space vertical>
              {layers.map(l => {
                const years = config.mapYears?.find(y => y.layerId === l.id);
                return (
                  <Radio key={l.id} value={l.id}>
                    {l.title}
                    {years ? (
                      <Typography.Text type="secondary">
                        {` · ${t('mapExport.PageYears', { years: formatYears(years) })}`}
                      </Typography.Text>
                    ) : null}
                  </Radio>
                );
              })}
            </Space>
          </Radio.Group>
        </Form.Item>
      ) : null}
      {frameChoice ? <Form.Item label={t('mapExport.Frame')}>{frameChoice}</Form.Item> : null}
      <Form.Item label={t('mapExport.Paper')}>
        <Radio.Group value={paper} optionType="button" buttonStyle="solid" onChange={e => setPaper(e.target.value)}>
          {mapPapers.map(p => (
            <Radio.Button key={p} value={p}>
              {p}
            </Radio.Button>
          ))}
        </Radio.Group>
      </Form.Item>
      <Form.Item label={t('mapExport.Orientation')}>
        {withTracks ? (
          <Radio.Group
            value={trackOrientation}
            optionType="button"
            buttonStyle="solid"
            onChange={e => setTrackOrientation(e.target.value)}
          >
            {(['AUTO', ...mapOrientations] as MapOrientationChoice[]).map(o => (
              <Radio.Button key={o} value={o}>
                {t(`mapExport.${o}`)}
              </Radio.Button>
            ))}
          </Radio.Group>
        ) : (
          <Radio.Group
            value={orientation}
            optionType="button"
            buttonStyle="solid"
            onChange={e => setOrientation(e.target.value)}
          >
            {mapOrientations.map(o => (
              <Radio.Button key={o} value={o}>
                {t(`mapExport.${o}`)}
              </Radio.Button>
            ))}
          </Radio.Group>
        )}
      </Form.Item>
      <Form.Item label={t('mapExport.Scale')}>
        <Segmented
          value={scale}
          options={scales.map(s => ({ value: s, label: formatScale(s) }))}
          style={{ flexWrap: 'wrap', maxWidth: '100%' }}
          onChange={value => setScale(Number(value))}
        />
      </Form.Item>
      <Form.Item label={t('mapExport.Quality')}>
        <Radio.Group value={quality} style={{ width: '100%' }} onChange={e => setQuality(e.target.value)}>
          <Space vertical style={{ width: '100%' }}>
            {mapQualities.map(q => {
              const used = effectiveZoom(qualityZoom(q), baseZoom, scale, centerLat);
              return (
                <Radio key={q} value={q} disabled={!prices[q][paper].available}>
                  <Typography.Text strong>{t(`mapExport.Quality${q}`)}</Typography.Text>{' '}
                  <Typography.Text type="secondary">
                    {t('mapExport.QualityInfo', {
                      zoom: used,
                      dpi: sharpnessDpi(used, scale, centerLat),
                      scale: formatScale(scale)
                    })}
                  </Typography.Text>
                  <br />
                  <Typography.Text>{paperPrice(paper, q)}</Typography.Text>
                  {oldPaperPrice(paper, q) ? (
                    <>
                      <br />
                      <Typography.Text>{oldPaperPrice(paper, q)}</Typography.Text>
                    </>
                  ) : null}
                  {prices[q][paper].available ? (
                    <>
                      <br />
                      <Typography.Text type="secondary">{pageSize(paper, orientation, used, scale)}</Typography.Text>
                    </>
                  ) : null}
                </Radio>
              );
            })}
          </Space>
        </Radio.Group>
        {qualityExamples(scale, paper)}
      </Form.Item>
      {osmChoice ? <Form.Item>{osmChoice}</Form.Item> : null}
      <Form.Item
        label={t('mapExport.MapTitle')}
        validateStatus={mapTitleTooLong ? 'error' : undefined}
        help={mapTitleTooLong ? t('mapExport.MapTitleTooLong', { max: MAP_TITLE_MAX_LENGTH }) : undefined}
      >
        <Input
          count={{ show: true, max: MAP_TITLE_MAX_LENGTH, strategy: characterCount }}
          value={mapTitle}
          placeholder={t('mapExport.MapTitlePlaceholder')}
          onChange={e => setMapTitle(e.target.value)}
        />
      </Form.Item>
    </Form>
  );

  const mapQuote = currentQuote?.response?.items[0];
  // The years of the maps of each page, and an older map (its price) when there is a break year
  const pageNote = (item: IMapQuoteItem | undefined, index: number) => {
    const years = item?.pageYears?.[index];
    return [
      years ? t('mapExport.PageYears', { years: formatYears(years) }) : '',
      oldPrices && item?.pageOld?.[index] ? t('mapExport.OldMap') : ''
    ]
      .filter(text => text)
      .join(' · ');
  };
  const pageNotes = (item: IMapQuoteItem | undefined) =>
    item?.pageAmounts ? item.pageAmounts.map((_, index) => pageNote(item, index)) : undefined;
  const extentStep =
    layout && center ? (
      <Space vertical style={{ width: '100%' }} size="small">
        <Space wrap>
          <Select
            value={grid.cols}
            prefix={`${t('mapExport.PagesAcross')}:`}
            aria-label={t('mapExport.PagesAcross')}
            options={pageCountOptions(config.maxCols)}
            onChange={cols => setGrid(previous => ({ ...previous, cols }))}
          />
          <Select
            value={grid.rows}
            prefix={`${t('mapExport.PagesDown')}:`}
            aria-label={t('mapExport.PagesDown')}
            options={pageCountOptions(config.maxRows)}
            onChange={rows => setGrid(previous => ({ ...previous, rows }))}
          />
          <Typography.Text strong>
            {/* The server knows the price of each page (older maps), until it answers the price of the map */}
            {`= ${t('mapExport.PageCount', { count: grid.cols * grid.rows })}, ${formatMoney(
              mapQuote && !mapQuote.error && mapQuote.amount !== undefined
                ? mapQuote.amount
                : (mapPrice(prices, quality, paper, grid.cols * grid.rows, copies) ?? 0)
            )}`}
          </Typography.Text>
          {!currentQuote ? <Spin size="small" /> : null}
        </Space>
        <Typography.Text type="secondary">{t('mapExport.PagesInfo', { overlap: config.overlapMm })}</Typography.Text>
        <Typography.Text type="secondary">
          {estimateText(
            gridEstimate(
              layout,
              mapQuote?.zoom ?? effectiveZoom(qualityZoom(quality), baseZoom, scale, center.lat),
              scale,
              center.lng,
              center.lat,
              grid.cols,
              grid.rows,
              config.overlapMm,
              vectors
            )
          )}
        </Typography.Text>
        {mapQuote?.error ? <Alert showIcon type="error" title={mapQuote.error} /> : null}
        {currentQuote?.error ? <Alert showIcon type="error" title={currentQuote.error} /> : null}
        <ExtentMap
          layer={layer}
          layout={layout}
          scale={scale}
          lng={center.lng}
          lat={center.lat}
          cols={grid.cols}
          rows={grid.rows}
          overlapMm={config.overlapMm}
          circleMm={mapPackage?.circleMm ?? 5}
          coverage={mapQuote?.coverage}
          pageNotes={pageNotes(mapQuote)}
          noMapText={t('mapExport.NoMap')}
          onMove={(lng, lat) => setCenter({ lng, lat })}
        />
      </Space>
    ) : (
      <Spin />
    );

  // The pages around the tracks, placed by themselves: how many, the price, and the pages in the map
  const trackPoints = chosenTracks.flatMap(track => track.path);
  const trackExtentStep = withTracks ? (
    <Space vertical style={{ width: '100%' }} size="small">
      {!currentTrackPages ? (
        <Space>
          <Spin size="small" />
          <Typography.Text type="secondary">{t('mapExport.PlacingTrackPages')}</Typography.Text>
        </Space>
      ) : currentTrackPages.error ? (
        <Alert showIcon type="error" title={t('mapExport.TrackPagesFailed', { error: currentTrackPages.error })} />
      ) : !currentTrackPages.pages ? (
        <Alert
          showIcon
          type="warning"
          title={t('mapExport.TracksDontFit', {
            pages: config.maxCols * config.maxRows,
            paper,
            scale: formatScale(scale)
          })}
        />
      ) : (
        <Space wrap>
          <Typography.Text strong>
            {`${t('mapExport.PageCount', { count: mapPageCount })}, ${formatMoney(
              mapQuote && !mapQuote.error && mapQuote.amount !== undefined
                ? mapQuote.amount
                : (mapPrice(prices, quality, paper, mapPageCount, copies) ?? 0)
            )}`}
          </Typography.Text>
          {!currentQuote ? <Spin size="small" /> : null}
          {defaultPlace ? (
            <Typography.Text type="secondary">
              {pageSize(
                paper,
                currentTrackPages.pages[0].orientation,
                mapQuote?.zoom ?? effectiveZoom(qualityZoom(quality), baseZoom, scale, defaultPlace.lat),
                scale
              )}
            </Typography.Text>
          ) : null}
        </Space>
      )}
      <Typography.Text type="secondary">{t('mapExport.TrackPagesInfo')}</Typography.Text>
      {mapQuote?.error ? <Alert showIcon type="error" title={mapQuote.error} /> : null}
      {currentQuote?.error ? <Alert showIcon type="error" title={currentQuote.error} /> : null}
      {layout && trackPoints.length > 0 ? (
        <ExtentMap
          layer={layer}
          layout={layout}
          scale={scale}
          lng={(Math.min(...trackPoints.map(p => p[0])) + Math.max(...trackPoints.map(p => p[0]))) / 2}
          lat={(Math.min(...trackPoints.map(p => p[1])) + Math.max(...trackPoints.map(p => p[1]))) / 2}
          cols={1}
          rows={1}
          overlapMm={config.overlapMm}
          circleMm={5}
          coverage={mapQuote?.coverage}
          pageNotes={pageNotes(mapQuote)}
          noMapText={t('mapExport.NoMap')}
          fixedPages={trackPageRects?.filter(rect => rect !== undefined) ?? []}
          tracks={chosenTracks}
          onMove={() => undefined}
        />
      ) : null}
    </Space>
  ) : null;

  const amount = currentQuote?.response?.amount;
  // An administrator doesn't pay, and doesn't need Swish
  // An administrator can also take the map without paying (the menu of the button)
  const adminFreeDisabled = !quoteOk || amount === undefined || !!printProblem;
  const payDisabled =
    adminFreeDisabled || (amount > 0 && (byInvoice ? !config.loggedIn || !emailValid : !config.swishEnabled));
  // The pages of the map grouped by the older maps or not: one group has one price per page, the calculation is shown
  const groups =
    !mapPackage && mapQuote?.pageAmounts && !mapQuote.error
      ? pagePriceGroups(mapQuote.pageOld ?? [], mapQuote.pageAmounts)
      : [];
  const price =
    groups.length === 1 && groups[0].old && oldPrices ? oldPrices.prices[quality][paper] : prices[quality][paper];
  // The price of each page when the older maps cost less
  const pagePrices =
    !mapPackage && oldPrices && mapQuote?.pageAmounts && !mapQuote.error ? (
      <div>
        <Typography.Text strong>{t('mapExport.PagePrices')}</Typography.Text>
        <Rows style={{ margin: '4px 0' }}>
          {mapQuote.pageAmounts.map((pageAmount, index) => {
            const years = mapQuote.pageYears?.[index];
            const old = !!mapQuote.pageOld?.[index];
            // Not shown when (almost) nothing is newly drawn
            const newer = mapQuote.pageNewer?.[index];
            return (
              <RowItem key={index}>
                <Typography.Text style={{ flex: '1 1 160px' }}>
                  {t('mapExport.PageN', { page: index + 1 })}
                  {years ? (
                    <Typography.Text type="secondary">
                      {` · ${t('mapExport.PageYears', { years: formatYears(years) })}`}
                    </Typography.Text>
                  ) : null}
                  {newer != null && newer >= 1 ? (
                    <Typography.Text type="secondary">
                      {` · ${t('mapExport.PageNewer', { percent: formatAreaPercent(newer) })}`}
                    </Typography.Text>
                  ) : null}
                </Typography.Text>
                <Tag color={old ? 'green' : 'blue'}>{old ? t('mapExport.OldMap') : t('mapExport.NewMap')}</Tag>
                <Typography.Text strong>{formatMoney(pageAmount)}</Typography.Text>
              </RowItem>
            );
          })}
        </Rows>
        <Typography.Text type="secondary">
          {t('mapExport.OldMapsInfo', {
            year: oldPrices.breakYear,
            percent: oldPrices.newMinPercent ?? mapExportNewMinPercent
          })}
        </Typography.Text>
      </div>
    ) : null;
  // A PDF the buyer prints, or printed by the club (when the package or the map has a price per runner)
  const deliveryChoice = printOffered ? (
    <Form layout="vertical">
      <Form.Item label={t('mapExport.Delivery')} style={{ marginBottom: 0 }}>
        <Radio.Group value={printing ? 'PRINT' : 'PDF'} onChange={e => setDelivery(e.target.value as MapDelivery)}>
          <Space vertical size={4}>
            <Radio value="PDF">{t('mapExport.DeliveryPdf')}</Radio>
            <Radio value="PRINT">{t('mapExport.DeliveryPrint', { price: formatMoney(printOffer?.price ?? 0) })}</Radio>
          </Space>
        </Radio.Group>
      </Form.Item>
    </Form>
  ) : null;
  const firstPrintDate = printFirstDate(printDays);
  const lastPrintDate = printLastDate();
  // The date of the training, who fetches the maps and a message to the responsible
  const printFields = (
    <Form layout="vertical">
      <Form.Item
        required
        label={t('mapExport.PrintDate')}
        htmlFor="mapPrintDate"
        extra={t('mapExport.PrintDateInfo', { days: printDays, date: firstPrintDate })}
        validateStatus={printProblem === 'early' || printProblem === 'late' ? 'error' : undefined}
        style={{ marginBottom: 8 }}
      >
        <DatePicker
          id="mapPrintDate"
          value={printInfo.date ? dayjs(printInfo.date) : null}
          format="YYYY-MM-DD"
          allowClear={false}
          disabledDate={d => d.format('YYYY-MM-DD') < firstPrintDate || d.format('YYYY-MM-DD') > lastPrintDate}
          onChange={d => setPrintInfo(old => ({ ...old, date: d ? d.format('YYYY-MM-DD') : '' }))}
        />
      </Form.Item>
      <Form.Item required label={t('mapExport.PrintName')} htmlFor="mapPrintName" style={{ marginBottom: 8 }}>
        <Input
          id="mapPrintName"
          maxLength={100}
          autoComplete="name"
          value={printInfo.name}
          style={{ maxWidth: 360 }}
          onChange={e => setPrintInfo(old => ({ ...old, name: e.target.value }))}
        />
      </Form.Item>
      <Form.Item
        required
        label={t('mapExport.PrintPhone')}
        htmlFor="mapPrintPhone"
        validateStatus={printInfo.phone.trim() && printProblem === 'phone' ? 'error' : undefined}
        help={printInfo.phone.trim() && printProblem === 'phone' ? t('mapExport.PrintPhoneInvalid') : undefined}
        style={{ marginBottom: 8 }}
      >
        <Input
          id="mapPrintPhone"
          type="tel"
          maxLength={32}
          autoComplete="tel"
          value={printInfo.phone}
          style={{ maxWidth: 240 }}
          onChange={e => setPrintInfo(old => ({ ...old, phone: e.target.value }))}
        />
      </Form.Item>
      <Form.Item label={t('mapExport.PrintMessage')} htmlFor="mapPrintMessage" style={{ marginBottom: 0 }}>
        <Input.TextArea
          id="mapPrintMessage"
          maxLength={1000}
          autoSize={{ minRows: 2, maxRows: 5 }}
          value={printInfo.message}
          onChange={e => setPrintInfo(old => ({ ...old, message: e.target.value }))}
        />
      </Form.Item>
    </Form>
  );
  // Pay (Swish or invoice), or get a free map. An administrator also gets the map without paying in the menu of the
  // button.
  const mainPayButton = (
    <Button
      type="primary"
      size="large"
      disabled={payDisabled}
      loading={ordering}
      onClick={() => (byInvoice ? onInvoice() : onPay())}
    >
      {amount === 0
        ? t('mapExport.GetFree')
        : byInvoice
          ? t('mapExport.OrderWithInvoice')
          : t('mapExport.PayWithSwish')}
    </Button>
  );
  const payButton =
    config.isAdmin && amount !== undefined && amount > 0 ? (
      <Space.Compact>
        {mainPayButton}
        <Dropdown
          disabled={adminFreeDisabled || ordering}
          menu={{
            items: [{ key: 'admin', label: t('mapExport.GetAsAdmin') }],
            onClick: () => onPay(true)
          }}
          placement="bottomRight"
        >
          <Button
            type="primary"
            size="large"
            icon={<DownOutlined />}
            aria-label={t('mapExport.GetAsAdmin')}
            title={t('mapExport.GetAsAdmin')}
          />
        </Dropdown>
      </Space.Compact>
    ) : (
      mainPayButton
    );

  const payStep = (
    <Row gutter={[24, 16]}>
      <Col xs={24} md={12} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
        {previewError ? (
          <Alert showIcon type="error" title={previewError} />
        ) : preview ? (
          <Spin spinning={previewLoading}>
            <PreviewCarousel slides={slides} />
          </Spin>
        ) : (
          <Spin size="large" style={{ margin: 48 }} />
        )}
        {preview?.warnings?.map(warning => (
          <Alert key={warning} showIcon type="warning" title={warning} style={{ width: '100%' }} />
        ))}
      </Col>
      <Col xs={24} md={12}>
        <Space vertical size="middle" style={{ width: '100%' }}>
          {deliveryChoice}
          {mapPackage ? (
            <Rows>
              {currentQuote?.response?.items.map((item, index) => (
                <RowItem key={index}>
                  <Typography.Text style={{ flex: '1 1 200px' }}>{item.title}</Typography.Text>
                  {(item.pages ?? 1) > 1 ? <Tag>{t('mapExport.PageCount', { count: item.pages })}</Tag> : null}
                  <Typography.Text strong>{formatMoney(item.amount ?? 0)}</Typography.Text>
                </RowItem>
              ))}
            </Rows>
          ) : (
            <Form layout="vertical">
              <Form.Item label={printing ? t('mapExport.Runners') : t('mapExport.Copies')} style={{ marginBottom: 8 }}>
                <InputNumber
                  min={1}
                  max={config.maxCopies}
                  value={copies}
                  style={{ width: 120 }}
                  onChange={value => setCopies(Math.max(1, Math.min(config.maxCopies, Number(value) || 1)))}
                />
              </Form.Item>
            </Form>
          )}
          <Alert
            showIcon
            type="info"
            title={
              printing
                ? t(mapPackage ? 'mapExport.PrintInfoItems' : 'mapExport.PrintInfo', {
                    price: formatMoney(printOffer?.price ?? 0),
                    days: printDays
                  })
                : mapPackage
                  ? t('mapExport.CopiesInfoItems')
                  : t('mapExport.CopiesInfo', { copies })
            }
          />
          {printing ? printFields : pagePrices}
          {amount !== undefined ? (
            <div>
              {!mapPackage && printing ? (
                <Typography.Text type="secondary">
                  {t('mapExport.PrintCalculation', {
                    count: copies,
                    price: formatMoney(printOffer?.price ?? 0),
                    total: formatMoney(amount)
                  })}
                </Typography.Text>
              ) : null}
              {!mapPackage && !printing && price.available && groups.length <= 1 ? (
                <Typography.Text type="secondary">
                  {t('mapExport.PriceCalculation', {
                    pages: mapPageCount,
                    base: formatMoney(price.base),
                    extra: copies - 1,
                    copy: formatMoney(price.copy),
                    total: formatMoney(amount)
                  })}
                </Typography.Text>
              ) : null}
              <Typography.Title level={3} style={{ margin: '4px 0 0 0' }}>
                {config.isAdmin ? t('mapExport.Price') : t('mapExport.Total')}:{' '}
                {amount === 0 ? t('mapExport.Free') : formatMoney(amount)}
              </Typography.Title>
            </div>
          ) : (
            <Spin size="small" />
          )}
          {amount !== undefined && amount > 0 && config.isAdmin ? (
            <Alert showIcon type="success" title={t('mapExport.AdminNoPayment')} />
          ) : null}
          {amount !== undefined && amount > 0 && !config.swishEnabled && !config.isAdmin && !invoicePossible ? (
            <Alert showIcon type="warning" title={t('mapExport.SwishOff')} />
          ) : null}
          {invoicePossible ? (
            <Form layout="vertical">
              <Form.Item label={t('mapExport.PaymentMethod')} style={{ marginBottom: 8 }}>
                <Radio.Group
                  value={byInvoice ? 'INVOICE' : 'SWISH'}
                  onChange={e => setPayMethod(e.target.value as MapPaymentMethod)}
                >
                  <Radio value="SWISH" disabled={!config.swishEnabled}>
                    {t('mapExport.Swish')}
                  </Radio>
                  <Radio value="INVOICE">{t('mapExport.Invoice')}</Radio>
                </Radio.Group>
              </Form.Item>
              {byInvoice && config.loggedIn ? (
                <Form.Item
                  label={t('mapExport.InvoiceEmail')}
                  htmlFor="mapInvoiceEmail"
                  extra={t(printing ? 'mapExport.PrintInvoiceInfo' : 'mapExport.InvoiceInfo', {
                    days: clubModel.invoice.daysToDueDate
                  })}
                  validateStatus={email && !emailValid ? 'error' : undefined}
                  help={email && !emailValid ? t('mapExport.InvoiceEmailInvalid') : undefined}
                  style={{ marginBottom: 8 }}
                >
                  <Input
                    id="mapInvoiceEmail"
                    type="email"
                    autoComplete="email"
                    maxLength={128}
                    value={invoiceEmail ?? config.buyerEmail ?? ''}
                    style={{ maxWidth: 360 }}
                    onChange={e => setInvoiceEmail(e.target.value)}
                  />
                </Form.Item>
              ) : null}
              {byInvoice && !config.loggedIn ? (
                <Alert showIcon type="info" title={t('mapExport.InvoiceLogin')} />
              ) : null}
            </Form>
          ) : null}
          {currentQuote?.response?.items.some(item => item.error) ? (
            <Alert
              showIcon
              type="error"
              title={currentQuote.response.items
                .filter(item => item.error)
                .map(item => item.error)
                .join(' ')}
            />
          ) : null}
          {orderError ? <Alert showIcon type="error" title={orderError} /> : null}
          {order && order.status === 'UNPAID' && orderKey === payKey && !paying && !byInvoice ? (
            <Alert showIcon type="warning" title={t('mapExport.NotPaid')} />
          ) : null}
          <Space wrap>
            {payButton}
            <Button size="large" onClick={restart}>
              {t('mapExport.Cancel')}
            </Button>
          </Space>
        </Space>
      </Col>
    </Row>
  );

  /** The account of the club (Bankgiro or PlusGirot), IBAN, BIC/SWIFT, the bank and the account holder, the ones set */
  const invoicePaymentItems = () => {
    const { account, accountType, bankName } = clubModel.invoice;
    const iban = clubModel.invoice.iban?.replace(/\s/g, '').toUpperCase();
    const bic = clubModel.invoice.bic?.replace(/\s/g, '').toUpperCase();
    const copyable = (text: string, shown = text) => <Typography.Text copyable={{ text }}>{shown}</Typography.Text>;
    return [
      ...(account?.trim()
        ? [{ key: 'account', label: accountType ?? 'Bankgiro', children: copyable(account.trim()) }]
        : []),
      ...(iban ? [{ key: 'iban', label: 'IBAN', children: copyable(iban, iban.replace(/(.{4})(?=.)/g, '$1 ')) }] : []),
      ...(bic ? [{ key: 'bic', label: 'BIC/SWIFT', children: copyable(bic) }] : []),
      ...((iban || bic) && bankName?.trim()
        ? [{ key: 'bank', label: t('invoice.bank'), children: bankName.trim() }]
        : []),
      ...(iban || bic ? [{ key: 'holder', label: t('invoice.accountHolder'), children: clubModel.clubInfo.name }] : [])
    ];
  };

  // The invoice is mailed, the maps are downloaded when it is paid (the link of the next mail, or my maps)
  const invoicedStep = invoiced ? (
    <Result
      style={{ padding: '16px 0' }}
      status="success"
      title={t('mapExport.InvoiceSent', { email: invoiced.email })}
      extra={
        <Space vertical size="middle" style={{ width: '100%', maxWidth: 620, textAlign: 'left' }}>
          <Descriptions
            bordered
            size="small"
            column={1}
            items={[
              {
                key: 'id',
                label: t('mapExport.InvoiceNumber'),
                children: (
                  <Typography.Text strong copyable style={{ fontSize: 16 }}>
                    {invoiced.order.orderCode}
                  </Typography.Text>
                )
              },
              { key: 'amount', label: t('mapExport.Amount'), children: formatMoney(invoiced.order.amount) },
              ...(invoiced.order.invoiceDueDate
                ? [{ key: 'due', label: t('mapExport.DueDate'), children: invoiced.order.invoiceDueDate }]
                : []),
              // Where to pay, the same as on the invoice (also IBAN and BIC/SWIFT for a payment from abroad)
              ...invoicePaymentItems()
            ]}
          />
          <Typography.Text type="secondary">
            {invoiced.order.delivery === 'PRINT'
              ? t('mapExport.PrintInvoiceSentInfo', { date: invoiced.order.printDate })
              : t('mapExport.InvoiceSentInfo')}
          </Typography.Text>
          <Space wrap>
            <Button icon={<DownloadOutlined />} onClick={invoiced.download}>
              {t('mapExport.DownloadInvoice')}
            </Button>
            <Button onClick={restart}>{t('mapExport.NewPurchase')}</Button>
          </Space>
        </Space>
      }
    />
  ) : null;

  // Printed by the club: paid (or free), the buyer fetches the maps
  const printedStep =
    order && order.delivery === 'PRINT' && !order.downloadable ? (
      <Result
        style={{ padding: '16px 0' }}
        status="success"
        title={t('mapExport.PrintOrdered', { date: order.printDate })}
        extra={
          <Space vertical size="middle" style={{ width: '100%', maxWidth: 620, textAlign: 'left' }}>
            <Descriptions
              bordered
              size="small"
              column={1}
              items={[
                {
                  key: 'id',
                  label: t('mapExport.PaymentId'),
                  children: (
                    <Typography.Text strong copyable style={{ fontSize: 16 }}>
                      {order.orderCode}
                    </Typography.Text>
                  )
                },
                ...(order.paymentReference
                  ? [{ key: 'ref', label: t('mapExport.SwishReference'), children: order.paymentReference }]
                  : []),
                { key: 'amount', label: t('mapExport.Amount'), children: formatMoney(order.amount) },
                { key: 'date', label: t('mapExport.PrintDate'), children: order.printDate }
              ]}
            />
            <Typography.Text type="secondary">{t('mapExport.PrintOrderedInfo')}</Typography.Text>
            <Button style={{ alignSelf: 'flex-start' }} onClick={restart}>
              {t('mapExport.NewPurchase')}
            </Button>
          </Space>
        }
      />
    ) : null;

  const canGoNext =
    (step === 'courses' && quoteOk) ||
    (step === 'paper' &&
      prices[quality][paper].available &&
      !mapTitleTooLong &&
      (!withTracks || chosenTrackIds.length > 0)) ||
    (step === 'extent' && quoteOk);

  return (
    <FullScreenWizard
      title={`${t('mapExport.BuyMap')}${
        mapPackage && step !== 'product'
          ? ` – ${mapPackage.title}`
          : withTracks && step !== 'product'
            ? ` – ${t('mapExport.MapWithTracks')}`
            : ''
      }`}
      steps={
        isMobile ? (
          <Typography.Text type="secondary">
            {stepIndex + 1}/{steps.length} · {stepTitles[step]}
          </Typography.Text>
        ) : (
          <Steps
            size="small"
            current={stepIndex}
            status={step === 'download' ? 'finish' : 'process'}
            // A previous step can be clicked, not after the payment
            items={steps.map((key, index) => ({
              key,
              title: stepTitles[key],
              disabled: step === 'download' || ordering || index >= stepIndex
            }))}
            onChange={index => goTo(steps[index])}
          />
        )
      }
      footer={
        step === 'product' || step === 'download' ? null : (
          <Footer>
            <Button onClick={back}>{t('mapExport.Back')}</Button>
            {step !== 'pay' ? (
              <Button type="primary" disabled={!canGoNext} onClick={next}>
                {t('mapExport.Next')}
              </Button>
            ) : null}
          </Footer>
        )
      }
    >
      {!config.swishEnabled && !config.invoiceEnabled ? (
        <Alert showIcon type="info" title={t('mapExport.TestProduct')} style={{ marginBottom: 12 }} />
      ) : null}
      {linkOrder?.error ? (
        <Alert showIcon closable type="error" title={linkOrder.error} style={{ marginBottom: 12 }} />
      ) : null}
      {linkOrder?.status && step === 'product' ? (
        <Alert
          showIcon
          closable
          type="warning"
          title={t('mapExport.InvoiceNotPaid', { code: linkOrder.status.orderCode })}
          style={{ marginBottom: 12 }}
        />
      ) : null}
      {step === 'product' ? productStep : null}
      {step === 'courses' ? coursesStep : null}
      {step === 'paper' ? paperStep : null}
      {step === 'extent' ? (withTracks ? trackExtentStep : extentStep) : null}
      {step === 'pay' ? payStep : null}
      {step === 'download' && invoiced ? invoicedStep : null}
      {step === 'download' && !invoiced && printedStep ? printedStep : null}
      {step === 'download' && order && !invoiced && !printedStep ? (
        <DownloadOrder url={url} order={order} onNew={restart} />
      ) : null}
      {paying && order ? (
        <SwishPaymentModal
          title={t('mapExport.BuyMap')}
          description={`${order.orderCode} · ${order.title}`}
          amount={order.amount}
          url={url}
          requestData={{ orderId: order.orderId, token: order.token }}
          onClose={onPaymentClosed}
        />
      ) : null}
    </FullScreenWizard>
  );
});

export default BuyMap;
