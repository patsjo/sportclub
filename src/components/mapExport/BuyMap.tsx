import { CopyOutlined, DeleteOutlined, DownloadOutlined, EnvironmentOutlined, PlusOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Form,
  Input,
  InputNumber,
  Radio,
  Row,
  Segmented,
  Select,
  Space,
  Spin,
  Steps,
  Tag,
  Typography
} from 'antd';
import { observer } from 'mobx-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import {
  IMapCourse,
  IMapExportConfigResponse,
  IMapOrderRequest,
  IMapOrderStatus,
  IMapPackage,
  IMapPreviewResponse,
  IMapQuoteResponse,
  MapOrientation,
  MapOrientationChoice,
  MapPaper,
  MapQuality,
  mapOrientations,
  mapPapers,
  mapQualities
} from '../../models/mapExportModel';
import { PostJsonData } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';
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
  frameName,
  lowestPrice,
  mapPrice,
  pageMegabytes,
  sharpnessDpi
} from './mapExportHelper';
import { IStoredMapOrder, removeStoredMapOrder, storedMapOrders, storeMapOrder } from './mapExportStorage';
import PreviewCarousel, { IPreviewSlide } from './PreviewCarousel';
import QualityExamples from './QualityExamples';

type StepKey = 'product' | 'courses' | 'paper' | 'extent' | 'pay' | 'download';

/** A course of the package on a paper in a scale (the same course can be chosen several times) */
interface ICourseChoice {
  key: number;
  courseId: number;
  paper: MapPaper;
  orientation: MapOrientationChoice;
  scale: number;
  copies: number;
}

const ProductCard = styled(Card)<{ $selected: boolean }>`
  height: 100%;
  cursor: pointer;
  border-color: ${props => (props.$selected ? '#5882e4' : undefined)};
  box-shadow: ${props => (props.$selected ? '0 0 0 2px rgba(88, 130, 228, 0.4)' : 'none')};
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

const ChoiceCard = styled.div<{ $warning: boolean; $error: boolean }>`
  border: 1px solid ${props => (props.$error ? '#ffccc7' : props.$warning ? '#ffd591' : '#d9d9d9')};
  background: ${props => (props.$error ? '#fff2f0' : props.$warning ? '#fffbe6' : '#ffffff')};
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
  const [stored, setStored] = useState<IStoredMapOrder[]>(() => (url ? storedMapOrders(url) : []));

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

  const request: IMapOrderRequest | undefined = mapPackage
    ? choices.length > 0
      ? {
          quality,
          items: choices.map(choice => ({
            layerId: mapPackage.layerId,
            packageId: mapPackage.packageId,
            courseId: choice.courseId,
            paper: choice.paper,
            orientation: choice.orientation,
            scale: choice.scale,
            copies: choice.copies,
            mapTitle: '',
            frame: frameId
          }))
        }
      : undefined
    : center
      ? {
          quality,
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
    setChoices([]);
    setCenter(undefined);
    setGrid({ cols: 1, rows: 1 });
    setCopies(1);
    setPreview(undefined);
    setOrder(undefined);
    setOrderKey(undefined);
    setOrderError(undefined);
  };

  const chooseProduct = (id: number | null) => {
    const newPackage = config?.packages.find(p => p.packageId === id);
    setPackageId(id);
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
    setChoices(old => old.map(choice => (choice.key === key ? { ...choice, ...values } : choice)));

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
          landscape: item.landscape,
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
      if (url) {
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
      }
      setOrder(status);
      setStep('download');
    },
    [url]
  );

  const onPay = () => {
    if (!request) return;
    setOrderError(undefined);
    // The same order again when nothing is changed (e.g. the payment was cancelled)
    if (order && orderKey === requestKey && order.status === 'UNPAID') {
      setPaying(true);
      return;
    }
    setOrdering(true);
    post<IMapOrderStatus>({ ...request, iType: 'ORDER' })
      .then(response => {
        if (!response) return;
        setOrder(response);
        setOrderKey(requestKey);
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

  const productStep = (
    <>
      <Row gutter={[12, 12]}>
        <Col xs={24} sm={12} lg={8}>
          <ProductCard
            hoverable
            $selected={packageId === null}
            title={
              <Space>
                <EnvironmentOutlined />
                {t('mapExport.MapOnly')}
              </Space>
            }
            onClick={() => chooseProduct(null)}
          >
            <Typography.Paragraph>{t('mapExport.MapOnlyInfo')}</Typography.Paragraph>
            <Typography.Text strong>{priceText(config.prices)}</Typography.Text>
          </ProductCard>
        </Col>
        {config.packages.map(p => (
          <Col key={p.packageId} xs={24} sm={12} lg={8}>
            <ProductCard
              hoverable
              $selected={packageId === p.packageId}
              title={p.title}
              extra={<Tag>{t('mapExport.TrainingPackage')}</Tag>}
              onClick={() => chooseProduct(p.packageId)}
            >
              {p.description ? <Typography.Paragraph>{p.description}</Typography.Paragraph> : null}
              <Typography.Paragraph type="secondary">
                {t('mapExport.Courses', { count: p.courses.length })} · {formatScale(p.scale)}
              </Typography.Paragraph>
              <Typography.Text strong>{priceText(p.prices)}</Typography.Text>
            </ProductCard>
          </Col>
        ))}
      </Row>
      {stored.length > 0 ? (
        <>
          <Typography.Title level={5} style={{ marginTop: 24 }}>
            {t('mapExport.MyPurchases')}
          </Typography.Title>
          {orderError ? <Alert showIcon type="error" title={orderError} /> : null}
          <Rows>
            {stored.map(item => (
              <RowItem key={item.orderId}>
                <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                  <Typography.Text strong>
                    {item.orderCode} · {item.creDate.substring(0, 10)}
                  </Typography.Text>
                  <br />
                  <Typography.Text type="secondary">{item.title}</Typography.Text>
                </div>
                <Button size="small" icon={<DownloadOutlined />} onClick={() => openStored(item)}>
                  {t('mapExport.Download')}
                </Button>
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

  // About how large a page of the PDF is
  const pageSize = (forPaper: MapPaper, forOrientation: MapOrientation, zoom: number, forScale: number) => {
    const forLayout = findLayout(config.layouts, forPaper, forOrientation, frameId);
    return forLayout
      ? t('mapExport.PageSize', {
          mb: formatMegabytes(pageMegabytes(forLayout, zoom, forScale, centerLat), i18n.language)
        })
      : '';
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
    const onePage = mapPrice(prices, quality, choice.paper, 1, choice.copies);
    const extraPages = !!quoteItem && !quoteItem.error && (quoteItem.pages ?? 1) > 1;
    // The next larger scale (more detail) that the course doesn't have yet, else a smaller one
    const scaleIndex = scales.indexOf(choice.scale);
    const otherScale = [...scales.slice(scaleIndex + 1), ...scales.slice(0, Math.max(0, scaleIndex)).reverse()].find(
      s => !choices.some(c => c.courseId === choice.courseId && c.scale === s)
    );
    return (
      <ChoiceCard key={choice.key} $warning={extraPages} $error={!!quoteItem?.error}>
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
            options={mapPapers.map(p => ({ value: p, label: p }))}
            onChange={value => changeChoice(choice.key, { paper: value })}
          />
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
          <Select<number>
            aria-label={t('mapExport.Scale')}
            value={choice.scale}
            style={{ width: 110 }}
            options={scales.map(s => ({ value: s, label: formatScale(s) }))}
            onChange={value => changeChoice(choice.key, { scale: value })}
          />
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
          {otherScale ? (
            <Button
              icon={<CopyOutlined />}
              aria-label={t('mapExport.SameCourseOtherScale')}
              title={t('mapExport.SameCourseOtherScale')}
              onClick={() => addChoice({ ...choice, scale: otherScale })}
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
              {extraPages ? (
                <Tag color="orange">{t('mapExport.ExtraPages', { count: quoteItem.pages })}</Tag>
              ) : (
                <Tag>{t('mapExport.PageCount', { count: 1 })}</Tag>
              )}
              <Typography.Text type="secondary">
                {quoteItem.orientation ? t(`mapExport.${quoteItem.orientation}`) : ''}
              </Typography.Text>
              <Typography.Text strong>{formatMoney(quoteItem.amount ?? 0)}</Typography.Text>
              <Typography.Text type="secondary">
                {pageSize(
                  choice.paper,
                  quoteItem.orientation ?? 'PORTRAIT',
                  quoteItem.zoom ?? effectiveZoom(qualityZoom(quality), baseZoom, choice.scale, centerLat),
                  choice.scale
                )}
              </Typography.Text>
              {extraPages && onePage !== undefined ? (
                <Typography.Text type="warning">
                  {t('mapExport.ExtraPagesInfo', {
                    count: quoteItem.pages,
                    margin: 5,
                    price: formatMoney(quoteItem.amount ?? 0),
                    onePage: formatMoney(onePage)
                  })}
                </Typography.Text>
              ) : null}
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
                  onClick={() =>
                    addChoice({
                      courseId: c.courseId,
                      paper: 'A4',
                      orientation: 'AUTO',
                      scale: mapPackage.scale,
                      copies: 1
                    })
                  }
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

  const paperStep = (
    <Form layout="vertical" style={{ maxWidth: 640 }}>
      {layers.length > 1 ? (
        <Form.Item label={t('mapExport.Map')}>
          <Radio.Group value={layerId} onChange={e => setChosenLayerId(e.target.value)}>
            <Space vertical>
              {layers.map(l => (
                <Radio key={l.id} value={l.id}>
                  {l.title}
                </Radio>
              ))}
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
            {`= ${t('mapExport.PageCount', { count: grid.cols * grid.rows })}, ${formatMoney(
              mapPrice(prices, quality, paper, grid.cols * grid.rows, 1) ?? 0
            )}`}
          </Typography.Text>
          {!currentQuote ? <Spin size="small" /> : null}
        </Space>
        <Typography.Text type="secondary">{t('mapExport.PagesInfo', { overlap: config.overlapMm })}</Typography.Text>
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
          circleMm={6}
          coverage={mapQuote?.coverage}
          noMapText={t('mapExport.NoMap')}
          onMove={(lng, lat) => setCenter({ lng, lat })}
        />
      </Space>
    ) : (
      <Spin />
    );

  const amount = currentQuote?.response?.amount;
  // An administrator doesn't pay, and doesn't need Swish
  const payDisabled = !quoteOk || amount === undefined || (amount > 0 && !config.swishEnabled && !config.isAdmin);
  const price = prices[quality][paper];
  const payStep = (
    <Row gutter={[24, 16]}>
      <Col xs={24} md={12} style={{ display: 'flex', justifyContent: 'center' }}>
        {previewError ? (
          <Alert showIcon type="error" title={previewError} />
        ) : preview ? (
          <Spin spinning={previewLoading}>
            <PreviewCarousel slides={slides} />
          </Spin>
        ) : (
          <Spin size="large" style={{ margin: 48 }} />
        )}
      </Col>
      <Col xs={24} md={12}>
        <Space vertical size="middle" style={{ width: '100%' }}>
          {mapPackage ? (
            <Rows>
              {currentQuote?.response?.items.map((item, index) => (
                <RowItem key={index}>
                  <Typography.Text style={{ flex: '1 1 200px' }}>{item.title}</Typography.Text>
                  {(item.pages ?? 1) > 1 ? (
                    <Tag color="orange">{t('mapExport.ExtraPages', { count: item.pages })}</Tag>
                  ) : null}
                  <Typography.Text strong>{formatMoney(item.amount ?? 0)}</Typography.Text>
                </RowItem>
              ))}
            </Rows>
          ) : (
            <Form layout="vertical">
              <Form.Item label={t('mapExport.Copies')} style={{ marginBottom: 8 }}>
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
            title={mapPackage ? t('mapExport.CopiesInfoItems') : t('mapExport.CopiesInfo', { copies })}
          />
          {amount !== undefined ? (
            <div>
              {!mapPackage && price.available ? (
                <Typography.Text type="secondary">
                  {t('mapExport.PriceCalculation', {
                    pages: grid.cols * grid.rows,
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
          {amount !== undefined && amount > 0 && !config.swishEnabled && !config.isAdmin ? (
            <Alert showIcon type="warning" title={t('mapExport.SwishOff')} />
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
          {order && order.status === 'UNPAID' && orderKey === requestKey && !paying ? (
            <Alert showIcon type="warning" title={t('mapExport.NotPaid')} />
          ) : null}
          <Space wrap>
            <Button type="primary" size="large" disabled={payDisabled} loading={ordering} onClick={onPay}>
              {amount === 0
                ? t('mapExport.GetFree')
                : config.isAdmin
                  ? t('mapExport.GetAsAdmin')
                  : t('mapExport.PayWithSwish')}
            </Button>
            <Button size="large" onClick={restart}>
              {t('mapExport.Cancel')}
            </Button>
          </Space>
        </Space>
      </Col>
    </Row>
  );

  const canGoNext =
    (step === 'courses' && quoteOk) ||
    (step === 'paper' && prices[quality][paper].available && !mapTitleTooLong) ||
    (step === 'extent' && quoteOk);

  return (
    <FullScreenWizard
      title={`${t('mapExport.BuyMap')}${mapPackage && step !== 'product' ? ` – ${mapPackage.title}` : ''}`}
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
      {!config.swishEnabled ? (
        <Alert showIcon type="info" title={t('mapExport.TestProduct')} style={{ marginBottom: 12 }} />
      ) : null}
      {step === 'product' ? productStep : null}
      {step === 'courses' ? coursesStep : null}
      {step === 'paper' ? paperStep : null}
      {step === 'extent' ? extentStep : null}
      {step === 'pay' ? payStep : null}
      {step === 'download' && order ? <DownloadOrder url={url} order={order} onNew={restart} /> : null}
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
