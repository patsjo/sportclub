import {
  BorderOuterOutlined,
  CopyOutlined,
  DeleteOutlined,
  DisconnectOutlined,
  DownloadOutlined,
  DownOutlined,
  PlusOutlined
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Collapse,
  Dropdown,
  Empty,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography
} from 'antd';
import { observer } from 'mobx-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CourseDifficulty,
  ICoursePrintLayout,
  ICourseWhiteArea,
  IMapAdminOrder,
  IMapCourse,
  IMapCourseSvg,
  IMapExportAdminResponse,
  IMapAd,
  IMapPackage,
  IMapPrices,
  IMapPrintSettings,
  IMapYearSettings,
  mapPackageGroups,
  mapPapers,
  mapQualities
} from '../../models/mapExportModel';
import { PostJsonData } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';
import { useTableScrollHeight } from '../../utils/useTableScrollHeight';
import { errorText, formatMoney } from '../invoices/invoiceHelper';
import CourseLayoutModal, { ICourseViewFrame } from './CourseLayoutModal';
import CourseTemplateModal, { CourseTemplateMode } from './CourseTemplateModal';
import { copiedLayouts, templateOfCourse, templateWithCourses } from './ocad/courseTemplate';
import { difficultyOptions } from './Difficulty';
import { ProgressText, useDownloadOrder } from './DownloadOrder';
import AdsAdmin from './AdsAdmin';
import InvoiceOrdersAdmin from './InvoiceOrdersAdmin';
import MapAreasAdmin from './MapAreasAdmin';
import MapInvoicesBadge from './MapInvoicesBadge';
import {
  exportLayers,
  formatScale,
  formatScales,
  frameName,
  mapExportDefaultPrices,
  packageScales
} from './mapExportHelper';
import OcadCourseModal, { IOcadCourseToSave } from './OcadCourseModal';
import PngCourseModal from './PngCourseModal';
import PricesTable from './PricesTable';
import PrintOrderTag from './PrintOrderTag';
import PrintSettingsFields, { printSettingsProblem } from './PrintSettingsFields';
import YearSettingsAdmin from './YearSettingsAdmin';
import XmlCourseModal, { IXmlCourse } from './XmlCourseModal';

type PackageForm = Omit<IMapPackage, 'courses'>;

const newPackage = (prices: IMapPrices, scale: number, layerId: string): PackageForm => ({
  packageId: 0,
  title: '',
  description: '',
  layerId,
  scale,
  circleMm: 5,
  prices,
  active: false,
  sortOrder: 0,
  group: 'TRAINING'
});

/** Map sales: the prices, the training packages with their courses, and the purchases */
const MapExportAdmin = observer(() => {
  const { t, i18n } = useTranslation();
  const { clubModel, sessionModel } = useMobxStore();
  const url = clubModel.mapExport?.url;
  const [messageApi, contextHolder] = message.useMessage();
  const [data, setData] = useState<IMapExportAdminResponse>();
  const [loadError, setLoadError] = useState<string>();
  const [prices, setPrices] = useState<IMapPrices>();
  // The club in the copyright and the break year, saved with the prices (undefined = an older server without them)
  const [yearSettings, setYearSettings] = useState<IMapYearSettings>();
  // The map without a course printed by the club, saved with the prices (undefined = without the columns)
  const [printSettings, setPrintSettings] = useState<IMapPrintSettings>();
  const [saving, setSaving] = useState(false);
  const [editPackage, setEditPackage] = useState<PackageForm>();
  const [xmlPackage, setXmlPackage] = useState<IMapPackage>();
  const [pngPackage, setPngPackage] = useState<IMapPackage>();
  const [ocadPackage, setOcadPackage] = useState<IMapPackage>();
  // The OCAD course whose pages and control description are placed, or the courses of a shared template (the one opened
  // first), with the layouts (of the template) and white areas it starts from
  const [layoutEdit, setLayoutEdit] = useState<{
    p: IMapPackage;
    courses: IMapCourse[];
    title: string;
    initial: ICoursePrintLayout[];
    whiteAreas: ICourseWhiteArea[];
    placeDescriptions?: boolean;
  }>();
  // The template of a course shared with other courses, or copied to another course
  const [templateCourse, setTemplateCourse] = useState<{
    p: IMapPackage;
    course: IMapCourse;
    mode: CourseTemplateMode;
  }>();
  const [search, setSearch] = useState('');
  const [orders, setOrders] = useState<IMapAdminOrder[]>();
  const [ordersLoading, setOrdersLoading] = useState(false);
  // The purchases fill the window, the header stays and only the rows scroll
  const { scrollHeight: ordersHeight, tableRef: ordersRef } = useTableScrollHeight();
  const { download, progress, error: downloadError } = useDownloadOrder(url ?? '');
  const [progressOrder, setProgressOrder] = useState<number>();
  const layers = useMemo(
    () =>
      clubModel.mapExport && clubModel.map
        ? exportLayers(clubModel.map.layers, clubModel.mapExport.layerIds, data?.layerIds)
        : [],
    [clubModel.map, clubModel.mapExport, data?.layerIds]
  );
  const layerTitle = (id: string) => layers.find(layer => layer.id === id)?.title ?? id;

  const post = useCallback(
    <T,>(values: Record<string, unknown>) => PostJsonData<T>(url!, values, true, sessionModel.authorizationHeader, 1),
    [sessionModel.authorizationHeader, url]
  );

  // The pages of the OCAD courses are placed in the first frame of the club, and shown in all of them
  const editFrameId = data?.layouts?.[0]?.frame;
  const editLayouts = data?.layouts?.filter(layout => layout.frame === editFrameId);
  const viewFrames: ICourseViewFrame[] = [...new Set((data?.layouts ?? []).map(layout => layout.frame ?? ''))]
    .filter(id => id !== '')
    .map(id => ({
      id,
      label: frameName(clubModel.mapExport?.frames, id, i18n.language),
      layouts: data!.layouts!.filter(layout => layout.frame === id)
    }));
  const frameImageUrl = (
    frameId: string,
    values: { paper: string; orientation: string; scale: number; page: number; pages: number },
    title: string,
    subtitle: string
  ) =>
    `${url}${url!.includes('?') ? '&' : '?'}${new URLSearchParams({
      iType: 'FRAME_OVERLAY',
      frame: frameId,
      paper: values.paper,
      orientation: values.orientation,
      scale: String(values.scale),
      page: String(values.page),
      pages: String(values.pages),
      title,
      subtitle
    }).toString()}`;

  // The advertisements of the club (the library), loaded on their own: an older database has no table for them
  const [ads, setAds] = useState<IMapAd[]>();
  const [adsError, setAdsError] = useState<string>();
  useEffect(() => {
    if (!url || !sessionModel.isAdmin) return;
    post<{ ads: IMapAd[] }>({ iType: 'ADS' })
      .then(response => setAds(response?.ads ?? []))
      .catch(e => setAdsError(t('mapExport.AdsFailed', { error: errorText(e) })));
  }, [post, sessionModel.isAdmin, t, url]);
  const adImageUrl = (adId: number) => `${url}${url!.includes('?') ? '&' : '?'}iType=AD_IMAGE&adId=${adId}`;
  const uploadAd = async (title: string, image: string) => {
    const response = await post<{ ad: IMapAd }>({ iType: 'SAVE_AD', title, image });
    if (response?.ad) setAds(old => [...(old ?? []), response.ad]);
  };
  const deleteAd = async (adId: number) => {
    await post({ iType: 'DELETE_AD', adId });
    setAds(old => old?.filter(ad => ad.adId !== adId));
  };

  const setPackages = (packages?: IMapPackage[]) => packages && setData(old => (old ? { ...old, packages } : old));

  useEffect(() => {
    if (!url || !sessionModel.isAdmin) return;
    // The frame of the club: the map on the page where the pages of the OCAD courses are placed
    post<IMapExportAdminResponse>({ iType: 'ADMIN', frames: clubModel.mapExport?.frames?.map(frame => frame.id) ?? [] })
      .then(response => {
        setData(response);
        setPrices(response?.prices);
        setYearSettings(response?.yearSettings);
        setPrintSettings(response?.print ?? undefined);
      })
      .catch(e => setLoadError(t('mapExport.LoadFailed', { url, error: errorText(e) })));
    // Loaded when the admin opens the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post, sessionModel.isAdmin, t, url]);

  const loadOrders = useCallback(
    (text: string) => {
      setOrdersLoading(true);
      post<{ orders: IMapAdminOrder[] }>({ iType: 'ORDERS', search: text })
        .then(response => setOrders(response?.orders ?? []))
        .catch(e => messageApi.error(errorText(e)))
        .finally(() => setOrdersLoading(false));
    },
    [messageApi, post]
  );

  const failed = (e: unknown) => messageApi.error(t('mapExport.SaveFailed', { error: errorText(e) }), 8);

  if (!url) return <Alert showIcon type="info" title={t('mapExport.NotConfigured')} />;
  if (!sessionModel.loggedIn || !sessionModel.isAdmin)
    return <Alert showIcon type="info" title={t('menu.OnlyAdmin')} />;
  if (loadError) return <Alert showIcon type="error" title={loadError} />;
  if (!data || !prices) return <Spin size="large" style={{ display: 'block', margin: '48px auto' }} />;

  // The prices of the map, and the club in the copyright and the break year
  const savePrices = () => {
    setSaving(true);
    post<{ prices: IMapPrices }>({ iType: 'SAVE_PRICES', prices })
      .then(response => {
        if (response) setPrices(response.prices);
        return yearSettings
          ? post<{ yearSettings: IMapYearSettings }>({ ...yearSettings, iType: 'SAVE_YEAR_SETTINGS' })
          : undefined;
      })
      .then(response => {
        if (response) {
          setYearSettings(response.yearSettings);
          setData(old => (old ? { ...old, yearSettings: response.yearSettings } : old));
        }
        return printSettings
          ? post<{ print: IMapPrintSettings }>({ iType: 'SAVE_PRINT_SETTINGS', print: printSettings })
          : undefined;
      })
      .then(response => {
        if (response) setPrintSettings(response.print);
        messageApi.success(t('mapExport.Saved'));
      })
      .catch(failed)
      .finally(() => setSaving(false));
  };

  const savePackage = () => {
    if (!editPackage) return;
    setSaving(true);
    post<{ packages: IMapPackage[] }>({ ...editPackage, iType: 'SAVE_PACKAGE' })
      .then(response => {
        setPackages(response?.packages);
        setEditPackage(undefined);
        messageApi.success(t('mapExport.Saved'));
      })
      .catch(failed)
      .finally(() => setSaving(false));
  };

  const deletePackage = (p: IMapPackage) =>
    post<{ packages: IMapPackage[]; hidden: boolean }>({ iType: 'DELETE_PACKAGE', packageId: p.packageId })
      .then(response => {
        setPackages(response?.packages);
        if (response?.hidden) messageApi.info(t('mapExport.PackageHidden'), 8);
      })
      .catch(failed);

  const updateCourse = (course: IMapCourse, values: Partial<Pick<IMapCourse, 'name' | 'difficulty' | 'sortOrder'>>) =>
    post<{ packages: IMapPackage[] }>({
      iType: 'UPDATE_COURSE',
      courseId: course.courseId,
      name: values.name ?? course.name,
      difficulty: (values.difficulty ?? course.difficulty) || null,
      sortOrder: values.sortOrder ?? course.sortOrder
    })
      .then(response => setPackages(response?.packages))
      .catch(failed);

  const deleteCourse = (course: IMapCourse) =>
    post<{ packages: IMapPackage[] }>({ iType: 'DELETE_COURSE', courseId: course.courseId })
      .then(response => setPackages(response?.packages))
      .catch(failed);

  const saveXmlCourses = async (p: IMapPackage, courses: IXmlCourse[], scale?: number) => {
    if (scale && scale !== p.scale) {
      const { courses: unused, ...form } = p;
      void unused;
      await post({ ...form, scale, iType: 'SAVE_PACKAGE' });
    }
    const response = await post<{ packages: IMapPackage[] }>({
      iType: 'SAVE_XML_COURSES',
      packageId: p.packageId,
      courses
    });
    setPackages(response?.packages);
    messageApi.success(t('mapExport.Saved'));
  };

  const saveOcadCourses = async (p: IMapPackage, courses: IOcadCourseToSave[], origin: [number, number]) => {
    const response = await post<{ packages: IMapPackage[] }>({
      iType: 'SAVE_SVG_COURSES',
      packageId: p.packageId,
      origin,
      courses
    });
    setPackages(response?.packages);
    messageApi.success(t('mapExport.Saved'));
  };

  const saveCourseLayouts = async (
    course: IMapCourse,
    layouts: ICoursePrintLayout[],
    whiteAreas: ICourseWhiteArea[]
  ) => {
    const response = await post<{ packages: IMapPackage[] }>({
      iType: 'SAVE_COURSE_LAYOUTS',
      courseId: course.courseId,
      layouts,
      whiteAreas
    });
    setPackages(response?.packages);
    messageApi.success(t('mapExport.Saved'));
  };

  // The courses a course shares its template with (it first), only itself when it shares none
  const templateCourses = (p: IMapPackage, course: IMapCourse) => {
    const ids = course.layoutTemplate?.courseIds ?? [];
    return [course, ...p.courses.filter(c => c.courseId !== course.courseId && ids.includes(c.courseId))];
  };

  // The pages of a course, of all the courses that share its template
  const openLayout = (p: IMapPackage, course: IMapCourse) => {
    const shared = templateCourses(p, course);
    const template = course.layoutTemplate;
    if (template && shared.length > 1)
      setLayoutEdit({
        p,
        courses: shared,
        title: shared.map(c => c.name).join(', '),
        initial: templateWithCourses(
          template.layouts,
          shared.map(c => c.courseId)
        ),
        whiteAreas: template.whiteAreas
      });
    else
      setLayoutEdit({
        p,
        courses: [course],
        title: course.name,
        initial: course.layouts ?? [],
        whiteAreas: course.whiteAreas ?? []
      });
  };

  // No longer shares the template, its pages stay
  const leaveTemplate = (course: IMapCourse) =>
    post<{ packages: IMapPackage[] }>({ iType: 'LEAVE_LAYOUT_TEMPLATE', courseId: course.courseId })
      .then(response => setPackages(response?.packages))
      .catch(e => messageApi.error(errorText(e)));

  // The template of the course shared with the chosen courses (opened to be saved), or copied to the chosen course
  const chooseTemplateCourses = (courseIds: number[]) => {
    if (!templateCourse) return;
    const { p, course, mode } = templateCourse;
    setTemplateCourse(undefined);
    const chosen = p.courses.filter(c => courseIds.includes(c.courseId) && c.courseId !== course.courseId);
    if (mode === 'copy') {
      const target = chosen[0];
      if (!target) return;
      setLayoutEdit({
        p,
        courses: [target],
        title: `${target.name} (${t('mapExport.CopiedFrom', { name: course.name })})`,
        initial: copiedLayouts(course.layouts ?? []),
        whiteAreas: course.whiteAreas ?? [],
        placeDescriptions: true
      });
      return;
    }
    if (chosen.length === 0) {
      if (course.layoutTemplate) void leaveTemplate(course);
      return;
    }
    const shared = [course, ...chosen];
    const ids = shared.map(c => c.courseId);
    const template = course.layoutTemplate;
    setLayoutEdit({
      p,
      courses: shared,
      title: shared.map(c => c.name).join(', '),
      initial: templateWithCourses(
        template ? template.layouts : templateOfCourse(course.layouts ?? [], course.courseId),
        ids
      ),
      whiteAreas: template?.whiteAreas ?? course.whiteAreas ?? []
    });
  };

  // One course, or each course of a template with its own layouts made from it
  const saveLayoutEdit = async (
    layouts: ICoursePrintLayout[],
    whiteAreas: ICourseWhiteArea[],
    courseLayouts?: Record<number, ICoursePrintLayout[]>
  ) => {
    if (!layoutEdit) return;
    const { p, courses } = layoutEdit;
    if (!courseLayouts || courses.length < 2) {
      await saveCourseLayouts(courses[0], layouts, whiteAreas);
      return;
    }
    const response = await post<{ packages: IMapPackage[] }>({
      iType: 'SAVE_LAYOUT_TEMPLATE',
      packageId: p.packageId,
      template: { courseIds: courses.map(c => c.courseId), layouts, whiteAreas },
      courses: courses.map(c => ({ courseId: c.courseId, layouts: courseLayouts[c.courseId] }))
    });
    setPackages(response?.packages);
    messageApi.success(t('mapExport.Saved'));
  };

  const layoutOptions = { maxCols: data.maxCols ?? 3, maxRows: data.maxRows ?? 3, overlapMm: data.overlapMm ?? 10 };

  const scaleOptions = (current: number) =>
    [...new Set([...data.scales, current])].sort((a, b) => b - a).map(s => ({ value: s, label: formatScale(s) }));

  const coursesTable = (p: IMapPackage) => (
    <Table<IMapCourse>
      size="small"
      rowKey="courseId"
      pagination={false}
      dataSource={p.courses}
      scroll={{ x: true }}
      locale={{ emptyText: t('mapExport.NoCourses') }}
      columns={[
        {
          title: t('mapExport.SortOrder'),
          key: 'sortOrder',
          width: 80,
          render: (_, course) => (
            <InputNumber
              size="small"
              style={{ width: 64 }}
              defaultValue={course.sortOrder}
              onBlur={e =>
                Number(e.target.value) !== course.sortOrder &&
                updateCourse(course, { sortOrder: Number(e.target.value) || 0 })
              }
            />
          )
        },
        {
          title: t('mapExport.CourseName'),
          key: 'name',
          render: (_, course) => (
            <Input
              size="small"
              defaultValue={course.name}
              maxLength={128}
              style={{ minWidth: 140 }}
              onBlur={e =>
                e.target.value.trim() &&
                e.target.value !== course.name &&
                updateCourse(course, { name: e.target.value })
              }
            />
          )
        },
        {
          title: t('mapExport.Difficulty'),
          key: 'difficulty',
          render: (_, course) => (
            <Select<CourseDifficulty>
              allowClear
              size="small"
              style={{ minWidth: 130 }}
              value={course.difficulty || undefined}
              options={difficultyOptions}
              onChange={difficulty => updateCourse(course, { difficulty: difficulty ?? '' })}
            />
          )
        },
        {
          title: t('mapExport.SourceType'),
          key: 'source',
          render: (_, course) => (
            <Space size={4}>
              <Tag>{course.sourceType === 'SVG' ? 'OCAD' : course.sourceType}</Tag>
              {(course.parts ?? 1) > 1 ? <Tag>{t('mapExport.CourseParts', { count: course.parts })}</Tag> : null}
              {course.relay ? (
                <Tag color="blue">
                  {t('mapExport.Relay')} · {t('mapExport.RelayLegCount', { count: course.relay.legs })}
                </Tag>
              ) : null}
              {!course.complete ? <Tag color="error">{t('mapExport.Incomplete')}</Tag> : null}
            </Space>
          )
        },
        {
          title: t('mapExport.PrintScales'),
          key: 'layouts',
          render: (_, course) =>
            course.sourceType === 'SVG' && data.layouts ? (
              <Space wrap size={4}>
                {[...new Set((course.layouts ?? []).map(layout => layout.scale))]
                  .sort((a, b) => b - a)
                  .map(scale => (
                    // The paper of the scale (both of an older course saved before one paper for each scale)
                    <Tag key={scale}>
                      {`${formatScale(scale)} (${mapPapers
                        .filter(paper => course.layouts?.some(l => l.scale === scale && l.paper === paper))
                        .join('/')})`}
                    </Tag>
                  ))}
                <Button size="small" icon={<BorderOuterOutlined />} onClick={() => openLayout(p, course)}>
                  {t('mapExport.PrintLayout')}
                </Button>
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: [
                      { key: 'share', label: t('mapExport.ShareTemplate'), disabled: !course.layouts?.length },
                      { key: 'copy', label: t('mapExport.CopyTemplate'), disabled: !course.layouts?.length }
                    ],
                    onClick: ({ key }) => setTemplateCourse({ p, course, mode: key as CourseTemplateMode })
                  }}
                >
                  <Button size="small" icon={<CopyOutlined />}>
                    {t('mapExport.Template')} <DownOutlined />
                  </Button>
                </Dropdown>
                {templateCourses(p, course).length > 1 ? (
                  <Space size={0}>
                    <Tooltip
                      title={t('mapExport.SharedWith', {
                        names: templateCourses(p, course)
                          .slice(1)
                          .map(c => c.name)
                          .join(', ')
                      })}
                    >
                      <Tag color="purple">{t('mapExport.SharedTemplate')}</Tag>
                    </Tooltip>
                    <Popconfirm
                      title={t('mapExport.LeaveTemplateConfirm')}
                      okText={t('mapExport.LeaveTemplate')}
                      onConfirm={() => leaveTemplate(course)}
                    >
                      <Button
                        size="small"
                        type="text"
                        icon={<DisconnectOutlined />}
                        aria-label={t('mapExport.LeaveTemplate')}
                        title={t('mapExport.LeaveTemplate')}
                      />
                    </Popconfirm>
                  </Space>
                ) : null}
              </Space>
            ) : null
        },
        {
          title: t('mapExport.Length'),
          key: 'length',
          render: (_, course) => (course.length > 0 ? `${course.length} m` : '')
        },
        {
          key: 'delete',
          render: (_, course) => (
            <Popconfirm
              title={t('mapExport.DeleteCourseConfirm', { name: course.name })}
              onConfirm={() => deleteCourse(course)}
            >
              <Button
                danger
                size="small"
                type="text"
                icon={<DeleteOutlined />}
                aria-label={t('mapExport.DeleteCourse')}
              />
            </Popconfirm>
          )
        }
      ]}
    />
  );

  // What a package is sold as: quality and paper with the base price and the extra print
  const packagePrices = (packagePrices: IMapPrices) => {
    const sold = mapQualities.flatMap(quality =>
      mapPapers
        .filter(paper => packagePrices[quality][paper].available)
        .map(paper =>
          t('mapExport.PackagePrice', {
            what: `${t(`mapExport.Quality${quality}`)} ${paper}`,
            base: formatMoney(packagePrices[quality][paper].base),
            copy: formatMoney(packagePrices[quality][paper].copy)
          })
        )
    );
    return sold.length > 0 ? sold.join(' · ') : t('mapExport.PackageNotSold');
  };

  const packagesTab = (
    <Space vertical style={{ width: '100%' }}>
      <Button icon={<PlusOutlined />} onClick={() => setEditPackage(newPackage(prices, 10000, layers[0]?.id ?? ''))}>
        {t('mapExport.NewPackage')}
      </Button>
      {data.packages.length === 0 ? (
        <Empty />
      ) : (
        <Collapse
          items={data.packages.map(p => ({
            key: p.packageId,
            label: (
              <Space wrap size={[8, 0]}>
                <Typography.Text strong>{p.title}</Typography.Text>
                <Typography.Text type="secondary">
                  {layers.length > 1 ? `${layerTitle(p.layerId)} · ` : ''}
                  {formatScales(packageScales(p))} · {t('mapExport.Courses', { count: p.courses.length })}
                </Typography.Text>
                {p.group === 'OLD_EVENT' ? <Tag>{t('mapExport.PackageTagOLD_EVENT')}</Tag> : null}
                {!p.active ? <Tag>{t('mapExport.Hidden')}</Tag> : null}
              </Space>
            ),
            children: (
              <Space vertical style={{ width: '100%' }}>
                <Typography.Text type="secondary">
                  {[p.description, `(${packagePrices(p.prices)})`].filter(text => text).join(' ')}
                </Typography.Text>
                <Space wrap>
                  <Button
                    onClick={() => {
                      const { courses: unused, ...form } = p;
                      void unused;
                      setEditPackage(form);
                    }}
                  >
                    {t('common.Edit')}
                  </Button>
                  <Button icon={<PlusOutlined />} onClick={() => setXmlPackage(p)}>
                    {t('mapExport.AddXmlCourses')}
                  </Button>
                  <Button icon={<PlusOutlined />} onClick={() => setOcadPackage(p)}>
                    {t('mapExport.AddOcadCourses')}
                  </Button>
                  <Button icon={<PlusOutlined />} onClick={() => setPngPackage(p)}>
                    {t('mapExport.AddPngCourse')}
                  </Button>
                  <Popconfirm
                    title={t('mapExport.DeletePackageConfirm', { title: p.title })}
                    onConfirm={() => deletePackage(p)}
                  >
                    <Button danger icon={<DeleteOutlined />}>
                      {t('mapExport.DeletePackage')}
                    </Button>
                  </Popconfirm>
                </Space>
                {coursesTable(p)}
              </Space>
            )
          }))}
        />
      )}
    </Space>
  );

  const ordersTab = (
    <Space vertical style={{ width: '100%' }}>
      <Input.Search
        allowClear
        enterButton
        placeholder={t('mapExport.SearchOrder')}
        value={search}
        style={{ maxWidth: 520 }}
        onChange={e => setSearch(e.target.value)}
        onSearch={value => loadOrders(value.trim())}
      />
      {downloadError ? (
        <Alert showIcon type="error" title={t('mapExport.DownloadFailed', { error: downloadError })} />
      ) : null}
      {progress ? <ProgressText progress={progress} /> : null}
      {/* Loaded when the tab is opened */}
      <div ref={ordersRef}>
        <Table<IMapAdminOrder>
          size="small"
          rowKey="orderId"
          loading={ordersLoading}
          dataSource={orders ?? []}
          pagination={{ pageSize: 25, hideOnSinglePage: true }}
          // As wide as the content, it scrolls sideways on a phone (the payment id stays)
          scroll={{ x: 'max-content', y: ordersHeight }}
          locale={{ emptyText: t('mapExport.NoOrders') }}
          columns={[
            { title: t('mapExport.PaymentId'), dataIndex: 'orderCode', key: 'orderCode', fixed: 'start' },
            {
              title: t('mapExport.OrderDate'),
              key: 'date',
              render: (_, o) => (
                <span style={{ whiteSpace: 'nowrap' }}>{(o.paidDate ?? o.creDate).substring(0, 10)}</span>
              )
            },
            {
              title: t('mapExport.What'),
              key: 'title',
              // A PDF of each item, the title wraps (not too narrow)
              render: (_, o) => (
                <Space vertical size={2} style={{ minWidth: 280 }}>
                  <PrintOrderTag order={o} />
                  {o.items.map((item, index) => (
                    <Space key={index} size={6}>
                      <Button
                        size="small"
                        icon={<DownloadOutlined />}
                        loading={progress?.item === index && progressOrder === o.orderId}
                        disabled={!!progress}
                        aria-label={t('mapExport.Download')}
                        title={t('mapExport.Download')}
                        onClick={() => {
                          setProgressOrder(o.orderId);
                          download(o, index, item.pages, false, true);
                        }}
                      />
                      <Typography.Text>{item.title}</Typography.Text>
                    </Space>
                  ))}
                </Space>
              )
            },
            { title: t('mapExport.Amount'), key: 'amount', render: (_, o) => formatMoney(o.amount) },
            { title: t('mapExport.Status'), key: 'status', render: (_, o) => t(`mapExport.Status${o.status}`) },
            {
              title: t('mapExport.Payer'),
              key: 'payer',
              render: (_, o) => [o.payerAlias, o.paymentReference].filter(x => x).join(' · ')
            },
            { title: t('mapExport.Downloads'), dataIndex: 'downloads', key: 'downloads' }
          ]}
        />
      </div>
    </Space>
  );

  return (
    <>
      {contextHolder}
      <Typography.Title level={3}>{t('mapExport.Admin')}</Typography.Title>
      <Tabs
        items={[
          {
            key: 'prices',
            label: t('mapExport.Prices'),
            children: (
              // The whole width, the table scrolls on a small phone
              <Space vertical style={{ width: '100%' }}>
                {yearSettings ? (
                  <YearSettingsAdmin
                    part="club"
                    value={yearSettings}
                    defaultClubName={data.defaultClubName ?? ''}
                    prices={prices}
                    onChange={setYearSettings}
                  />
                ) : null}
                <Typography.Title level={5} style={{ margin: 0 }}>
                  {t('mapExport.MapPrices')}
                </Typography.Title>
                <Typography.Text type="secondary">{t('mapExport.PricesInfo')}</Typography.Text>
                <PricesTable value={prices} onChange={setPrices} />
                {yearSettings ? (
                  <YearSettingsAdmin
                    part="breakYear"
                    value={yearSettings}
                    defaultClubName={data.defaultClubName ?? ''}
                    prices={prices}
                    onChange={setYearSettings}
                  />
                ) : null}
                {printSettings ? (
                  <>
                    <Typography.Title level={5} style={{ margin: 0 }}>
                      {t('mapExport.PrintTitle')}
                    </Typography.Title>
                    <PrintSettingsFields value={printSettings} onChange={setPrintSettings} />
                  </>
                ) : data.print === null ? (
                  <Alert showIcon type="info" title={t('mapExport.PrintColumnsMissing')} />
                ) : null}
                <Button
                  type="primary"
                  loading={saving}
                  disabled={!!printSettings && !!printSettingsProblem(printSettings)}
                  onClick={savePrices}
                >
                  {t('common.Save')}
                </Button>
              </Space>
            )
          },
          { key: 'packages', label: t('mapExport.Packages'), children: packagesTab },
          {
            key: 'areas',
            label: t('mapExport.MapAreas'),
            children: (
              <MapAreasAdmin
                layers={layers}
                // An older server has no areas
                areasTable={!!data.areasTable}
                areas={data.areas ?? []}
                yearSettings={
                  data.yearSettings ?? { clubName: '', breakYear: null, oldPrices: mapExportDefaultPrices() }
                }
                defaultClubName={data.defaultClubName ?? ''}
                post={post}
                onAreas={areas => setData(old => (old ? { ...old, areas } : old))}
              />
            )
          },
          {
            key: 'ads',
            label: t('mapExport.AdLibrary'),
            children: (
              <AdsAdmin ads={ads} error={adsError} imageUrl={adImageUrl} onUpload={uploadAd} onDelete={deleteAd} />
            )
          },
          // The maps ordered with an invoice (the newer servers, the badge counts the unpaid)
          ...(data.invoiceOrders
            ? [
                {
                  key: 'invoices',
                  label: (
                    <MapInvoicesBadge offset={[10, -2]} size="small">
                      {t('mapExport.InvoiceOrders')}
                    </MapInvoicesBadge>
                  ),
                  children: <InvoiceOrdersAdmin post={post} />
                }
              ]
            : []),
          { key: 'orders', label: t('mapExport.CompletedOrders'), children: ordersTab }
        ]}
        // The purchases are loaded the first time the tab is opened
        onChange={key => {
          if (key === 'orders' && !orders && !ordersLoading) loadOrders(search.trim());
        }}
      />
      {editPackage ? (
        <Modal
          open
          destroyOnHidden
          width="min(96vw, 720px)"
          title={editPackage.packageId ? editPackage.title : t('mapExport.NewPackage')}
          okText={t('common.Save')}
          cancelText={t('mapExport.Cancel')}
          okButtonProps={{
            loading: saving,
            disabled: !editPackage.title.trim() || (!!editPackage.print && !!printSettingsProblem(editPackage.print))
          }}
          onOk={savePackage}
          onCancel={() => setEditPackage(undefined)}
        >
          <Form layout="vertical">
            <Form.Item required label={t('mapExport.PackageTitle')}>
              <Input
                value={editPackage.title}
                maxLength={128}
                onChange={e => setEditPackage({ ...editPackage, title: e.target.value })}
              />
            </Form.Item>
            <Form.Item label={t('mapExport.Description')}>
              <Input.TextArea
                value={editPackage.description}
                maxLength={1024}
                autoSize={{ minRows: 2, maxRows: 6 }}
                onChange={e => setEditPackage({ ...editPackage, description: e.target.value })}
              />
            </Form.Item>
            <Space wrap size="large">
              <Form.Item label={t('mapExport.PackageGroup')} tooltip={t('mapExport.PackageGroupInfo')}>
                <Select
                  style={{ minWidth: 180 }}
                  value={editPackage.group ?? 'TRAINING'}
                  options={mapPackageGroups.map(group => ({
                    value: group,
                    label: t(`mapExport.PackageGroup${group}`)
                  }))}
                  onChange={group => setEditPackage({ ...editPackage, group })}
                />
              </Form.Item>
              {layers.length > 1 ? (
                <Form.Item label={t('mapExport.Map')}>
                  <Select
                    style={{ minWidth: 200 }}
                    value={editPackage.layerId}
                    options={layers.map(layer => ({ value: layer.id, label: layer.title }))}
                    onChange={layerId => setEditPackage({ ...editPackage, layerId })}
                  />
                </Form.Item>
              ) : null}
              <Form.Item label={t('mapExport.BaseScale')} tooltip={t('mapExport.BaseScaleInfo')}>
                <Select
                  style={{ width: 130 }}
                  value={editPackage.scale}
                  options={scaleOptions(editPackage.scale)}
                  onChange={scale => setEditPackage({ ...editPackage, scale })}
                />
              </Form.Item>
              <Form.Item label={t('mapExport.CircleMm')} tooltip={t('mapExport.CircleMmInfo')}>
                <InputNumber
                  min={3}
                  max={12}
                  step={0.5}
                  value={editPackage.circleMm}
                  onChange={circleMm => setEditPackage({ ...editPackage, circleMm: Number(circleMm) || 5 })}
                />
              </Form.Item>
              <Form.Item label={t('mapExport.SortOrder')}>
                <InputNumber
                  value={editPackage.sortOrder}
                  onChange={sortOrder => setEditPackage({ ...editPackage, sortOrder: Number(sortOrder) || 0 })}
                />
              </Form.Item>
              <Form.Item label={t('mapExport.Active')}>
                <Switch checked={editPackage.active} onChange={active => setEditPackage({ ...editPackage, active })} />
              </Form.Item>
            </Space>
            <Form.Item label={t('mapExport.Prices')} extra={t('mapExport.PricesInfo')}>
              <PricesTable
                value={editPackage.prices}
                onChange={value => setEditPackage({ ...editPackage, prices: value })}
              />
            </Form.Item>
            {/* A server with the columns of the printed maps */}
            {data.print !== undefined && data.print !== null ? (
              <Form.Item label={t('mapExport.PrintTitle')} style={{ marginBottom: 0 }}>
                <PrintSettingsFields
                  value={editPackage.print ?? { price: null, days: 7, email: '' }}
                  onChange={print => setEditPackage({ ...editPackage, print })}
                />
              </Form.Item>
            ) : null}
          </Form>
        </Modal>
      ) : null}
      {xmlPackage ? (
        <XmlCourseModal
          onSave={(courses, scale) => saveXmlCourses(xmlPackage, courses, scale)}
          onClose={() => setXmlPackage(undefined)}
        />
      ) : null}
      {ocadPackage ? (
        <OcadCourseModal
          scales={data.scales}
          defaultScale={ocadPackage.scale}
          frameLayouts={editLayouts}
          options={layoutOptions}
          existing={ocadPackage.courses.filter(course => course.sourceType === 'SVG')}
          onSave={(courses, origin) => saveOcadCourses(ocadPackage, courses, origin)}
          onClose={() => setOcadPackage(undefined)}
        />
      ) : null}
      {layoutEdit && editLayouts ? (
        <CourseLayoutModal
          title={layoutEdit.title}
          courses={layoutEdit.courses.map(course => ({
            courseId: course.courseId,
            name: course.name,
            load: () =>
              post<IMapCourseSvg>({ iType: 'COURSE_SVG', courseId: course.courseId }).then(response => ({
                origin: response!.origin,
                parts: response!.parts
              }))
          }))}
          placeDescriptions={layoutEdit.placeDescriptions}
          scales={data.scales}
          defaultScale={layoutEdit.p.scale}
          initial={layoutEdit.initial}
          initialWhiteAreas={layoutEdit.whiteAreas}
          frameLayouts={editLayouts}
          viewFrames={viewFrames}
          frameImageUrl={(frameId, values, courseName) =>
            frameImageUrl(frameId, values, layoutEdit.p.title, courseName)
          }
          ads={ads ?? []}
          adImageUrl={adImageUrl}
          packageAds={layoutEdit.p.courses
            .filter(c => !layoutEdit.courses.some(edited => edited.courseId === c.courseId))
            .flatMap(c => (c.layouts ?? []).flatMap(l => l.pages.flatMap(page => page.ads ?? [])))}
          options={layoutOptions}
          tileLayer={layers.find(layer => layer.id === layoutEdit.p.layerId)}
          onSave={saveLayoutEdit}
          onClose={() => setLayoutEdit(undefined)}
        />
      ) : null}
      {templateCourse ? (
        <CourseTemplateModal
          mode={templateCourse.mode}
          course={templateCourse.course}
          courses={templateCourse.p.courses}
          onOk={chooseTemplateCourses}
          onCancel={() => setTemplateCourse(undefined)}
        />
      ) : null}
      {pngPackage ? (
        <PngCourseModal
          mapExtent={layers.find(layer => layer.id === pngPackage.layerId)?.fullExtent ?? layers[0]?.fullExtent}
          onCreate={course =>
            post<{ courseId: number }>({ ...course, iType: 'SAVE_PNG_COURSE', packageId: pngPackage.packageId }).then(
              response => response!.courseId
            )
          }
          onChunk={(courseId, x, y, image) =>
            post({ iType: 'ADD_COURSE_IMAGE', courseId, x, y, image }).then(() => undefined)
          }
          onComplete={(courseId, extent) =>
            post<{ packages: IMapPackage[] }>({ iType: 'COMPLETE_COURSE', courseId, ...extent }).then(response => {
              setPackages(response?.packages);
              messageApi.success(t('mapExport.Saved'));
            })
          }
          onClose={() => setPngPackage(undefined)}
        />
      ) : null}
    </>
  );
});

export default MapExportAdmin;
