import { DeleteOutlined, DownloadOutlined, PlusOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Collapse,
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
  Typography
} from 'antd';
import { observer } from 'mobx-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CourseDifficulty,
  IMapAdminOrder,
  IMapCourse,
  IMapExportAdminResponse,
  IMapPackage,
  IMapPrices
} from '../../models/mapExportModel';
import { PostJsonData } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';
import { errorText, formatMoney } from '../invoices/invoiceHelper';
import { difficultyOptions } from './Difficulty';
import { ProgressText, useDownloadOrder } from './DownloadOrder';
import MapAreasAdmin from './MapAreasAdmin';
import { exportLayers, formatScale, mapExportDefaultPrices } from './mapExportHelper';
import PngCourseModal from './PngCourseModal';
import PricesTable from './PricesTable';
import XmlCourseModal, { IXmlCourse } from './XmlCourseModal';

type PackageForm = Omit<IMapPackage, 'courses'>;

const newPackage = (prices: IMapPrices, scale: number, layerId: string): PackageForm => ({
  packageId: 0,
  title: '',
  description: '',
  layerId,
  scale,
  circleMm: 6,
  prices,
  active: false,
  sortOrder: 0
});

/** Map sales: the prices, the training packages with their courses, and the purchases */
const MapExportAdmin = observer(() => {
  const { t } = useTranslation();
  const { clubModel, sessionModel } = useMobxStore();
  const url = clubModel.mapExport?.url;
  const [messageApi, contextHolder] = message.useMessage();
  const [data, setData] = useState<IMapExportAdminResponse>();
  const [loadError, setLoadError] = useState<string>();
  const [prices, setPrices] = useState<IMapPrices>();
  const [saving, setSaving] = useState(false);
  const [editPackage, setEditPackage] = useState<PackageForm>();
  const [xmlPackage, setXmlPackage] = useState<IMapPackage>();
  const [pngPackage, setPngPackage] = useState<IMapPackage>();
  const [search, setSearch] = useState('');
  const [orders, setOrders] = useState<IMapAdminOrder[]>();
  const [ordersLoading, setOrdersLoading] = useState(false);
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

  const setPackages = (packages?: IMapPackage[]) => packages && setData(old => (old ? { ...old, packages } : old));

  useEffect(() => {
    if (!url || !sessionModel.isAdmin) return;
    post<IMapExportAdminResponse>({ iType: 'ADMIN' })
      .then(response => {
        setData(response);
        setPrices(response?.prices);
      })
      .catch(e => setLoadError(t('mapExport.LoadFailed', { url, error: errorText(e) })));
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

  const savePrices = () => {
    setSaving(true);
    post<{ prices: IMapPrices }>({ iType: 'SAVE_PRICES', prices })
      .then(response => {
        if (response) setPrices(response.prices);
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
              <Tag>{course.sourceType}</Tag>
              {!course.complete ? <Tag color="error">{t('mapExport.Incomplete')}</Tag> : null}
            </Space>
          )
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
                  {formatScale(p.scale)} · {t('mapExport.Courses', { count: p.courses.length })}
                </Typography.Text>
                {!p.active ? <Tag>{t('mapExport.Hidden')}</Tag> : null}
              </Space>
            ),
            children: (
              <Space vertical style={{ width: '100%' }}>
                {p.description ? <Typography.Text type="secondary">{p.description}</Typography.Text> : null}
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
      {orders ? (
        <Table<IMapAdminOrder>
          size="small"
          rowKey="orderId"
          loading={ordersLoading}
          dataSource={orders}
          pagination={{ pageSize: 25, hideOnSinglePage: true }}
          scroll={{ x: true }}
          locale={{ emptyText: t('mapExport.NoOrders') }}
          columns={[
            { title: t('mapExport.PaymentId'), dataIndex: 'orderCode', key: 'orderCode' },
            {
              title: t('mapExport.OrderDate'),
              key: 'date',
              render: (_, o) => (o.paidDate ?? o.creDate).substring(0, 10)
            },
            {
              title: t('mapExport.What'),
              key: 'title',
              // A PDF of each item
              render: (_, o) => (
                <Space vertical size={2}>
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
      ) : (
        <Button onClick={() => loadOrders('')}>{t('mapExport.Orders')}</Button>
      )}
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
                <Typography.Title level={5} style={{ margin: 0 }}>
                  {t('mapExport.MapPrices')}
                </Typography.Title>
                <Typography.Text type="secondary">{t('mapExport.PricesInfo')}</Typography.Text>
                <PricesTable value={prices} onChange={setPrices} />
                <Button type="primary" loading={saving} onClick={savePrices}>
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
                prices={prices}
                post={post}
                onAreas={areas => setData(old => (old ? { ...old, areas } : old))}
                onYearSettings={yearSettings => setData(old => (old ? { ...old, yearSettings } : old))}
              />
            )
          },
          { key: 'orders', label: t('mapExport.Orders'), children: ordersTab }
        ]}
      />
      {editPackage ? (
        <Modal
          open
          destroyOnHidden
          width="min(96vw, 720px)"
          title={editPackage.packageId ? editPackage.title : t('mapExport.NewPackage')}
          okText={t('common.Save')}
          cancelText={t('mapExport.Cancel')}
          okButtonProps={{ loading: saving, disabled: !editPackage.title.trim() }}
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
              <Form.Item label={t('mapExport.Scale')}>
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
                  onChange={circleMm => setEditPackage({ ...editPackage, circleMm: Number(circleMm) || 6 })}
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
          </Form>
        </Modal>
      ) : null}
      {xmlPackage ? (
        <XmlCourseModal
          onSave={(courses, scale) => saveXmlCourses(xmlPackage, courses, scale)}
          onClose={() => setXmlPackage(undefined)}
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
