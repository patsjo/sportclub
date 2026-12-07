import { AimOutlined, DeleteOutlined, EditOutlined, FormOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Grid,
  Input,
  InputNumber,
  message,
  Popconfirm,
  Row,
  Select,
  Space,
  Table,
  Typography
} from 'antd';
import { Feature, Map, MapBrowserEvent, View } from 'ol';
import { defaults as defaultControls } from 'ol/control';
import { Polygon } from 'ol/geom';
import { Draw, Modify } from 'ol/interaction';
import { DrawEvent } from 'ol/interaction/Draw';
import { Tile as TileLayer, Vector as VectorLayer } from 'ol/layer';
import { OSM, XYZ } from 'ol/source';
import VectorSource from 'ol/source/Vector';
import { Fill, Stroke, Style, Text } from 'ol/style';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import { IMapArea, IMapYearSettings } from '../../models/mapExportModel';
import { IMapTileLayerProps } from '../../models/mobxClubModel';
import { errorText } from '../invoices/invoiceHelper';
import { drawnYearsText, latOf, lngOf, mercatorX, mercatorY, yearColor } from './mapExportHelper';

const MapDiv = styled.div`
  width: 100%;
  /* dvh is the visible height on a phone (vh includes the area behind the browser bars), vh is the fallback */
  height: 45vh;
  height: 45dvh;
  min-height: 260px;
  border: 1px solid #d9d9d9;
  border-radius: 6px;
  overflow: hidden;
`;

/** The area that is drawn or changed, its polygon is the feature in the map */
interface IEditArea {
  areaId: number;
  name: string;
  year: number | null;
}

interface IMapAreasAdminProps {
  layers: IMapTileLayerProps[];
  /** The table MAP_AREAS is in the database */
  areasTable: boolean;
  areas: IMapArea[];
  /** The saved club in the copyright */
  yearSettings: IMapYearSettings;
  /** The club in the copyright when none is given */
  defaultClubName: string;
  post: <T>(values: Record<string, unknown>) => Promise<T | undefined>;
  onAreas: (areas: IMapArea[]) => void;
}

const ringOf = (polygon: [number, number][]) => {
  const ring = polygon.map(([lng, lat]) => [mercatorX(lng), mercatorY(lat)]);
  return ring.length > 0 ? [...ring, ring[0]] : ring;
};

const polygonOf = (feature: Feature<Polygon>): [number, number][] => {
  const ring = feature.getGeometry()?.getCoordinates()[0] ?? [];
  return ring.slice(0, Math.max(0, ring.length - 1)).map(([x, y]) => [lngOf(x), latOf(y)]);
};

/**
 * The areas of the maps with the year they are drawn, drawn in the map (they may overlap, the newest year counts). The
 * club in the copyright and the break year are on the tab Prices (YearSettingsAdmin).
 */
const MapAreasAdmin = ({
  layers,
  areasTable,
  areas,
  yearSettings,
  defaultClubName,
  post,
  onAreas
}: IMapAreasAdminProps) => {
  const { t } = useTranslation();
  const [messageApi, contextHolder] = message.useMessage();
  const [chosenLayerId, setChosenLayerId] = useState<string>();
  const layerId = chosenLayerId && layers.some(l => l.id === chosenLayerId) ? chosenLayerId : (layers[0]?.id ?? '');
  const layer = layers.find(l => l.id === layerId);
  const layerAreas = useMemo(() => areas.filter(area => area.layerId === layerId), [areas, layerId]);
  const [drawing, setDrawing] = useState(false);
  const [editing, setEditing] = useState<IEditArea>();
  const [saving, setSaving] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [listHeight, setListHeight] = useState<number>();
  const [mapHeight, setMapHeight] = useState<number>();
  // Map and list side by side: the map fills the window down to its bottom. On a phone the map keeps its height (45%
  // of the window), so the page can be scrolled past it.
  const sideBySide = !!Grid.useBreakpoint().lg;
  useEffect(() => {
    const element = mapRef.current;
    if (!sideBySide || !element) {
      setMapHeight(undefined);
      return;
    }
    const measure = () => {
      // Not shown (another tab)
      if (!element.offsetParent) return;
      // From the top of the page, the same also when the page is scrolled
      const top = element.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(300, Math.floor(window.innerHeight - top - 16));
      setMapHeight(current => (current === next ? current : next));
    };
    // What is above changes (e.g. the alert), and so does the window, also when the tab is shown
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    observer.observe(element);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [sideBySide]);
  // The list (with the edit form above it) is as high as the map, its header stays and only the rows scroll
  useEffect(() => {
    const map = mapRef.current;
    const list = listRef.current;
    if (!map || !list) return;
    const measure = () => {
      // The rows: the scrolling body when scroll.y is set, else the rows of the table
      const body =
        list.querySelector<HTMLElement>('.ant-table-body') ?? list.querySelector<HTMLElement>('.ant-table-tbody');
      if (!body) return;
      const above = body.getBoundingClientRect().top - list.getBoundingClientRect().top;
      const next = Math.max(150, Math.floor(map.getBoundingClientRect().height - above));
      setListHeight(current => (current === next ? current : next));
    };
    // The map follows the window height, and the rows move down when an area is edited above them
    const observer = new ResizeObserver(measure);
    observer.observe(map);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);
  const areaSource = useMemo(() => new VectorSource<Feature<Polygon>>(), []);
  const editSource = useMemo(() => new VectorSource<Feature<Polygon>>(), []);
  const tileLayer = useMemo(() => new TileLayer(), []);
  const fittedLayer = useRef<string | undefined>(undefined);
  const editingRef = useRef(editing);
  useEffect(() => {
    editingRef.current = editing;
  }, [editing]);

  const years = layerAreas.map(area => area.year);
  const from = years.length > 0 ? Math.min(...years) : 0;
  const to = years.length > 0 ? Math.max(...years) : 0;

  const map = useMemo(
    () =>
      new Map({
        controls: defaultControls({ zoom: true, rotate: false, attribution: false }),
        layers: [
          new TileLayer({ source: new OSM() }),
          tileLayer,
          new VectorLayer({ source: areaSource }),
          new VectorLayer({
            source: editSource,
            style: new Style({
              stroke: new Stroke({ color: '#000000', width: 3, lineDash: [8, 6] }),
              fill: new Fill({ color: 'rgba(255, 255, 255, 0.25)' })
            })
          })
        ],
        view: new View({ center: [0, 0], zoom: 2, maxZoom: 19 })
      }),
    [areaSource, editSource, tileLayer]
  );

  useEffect(() => {
    map.setTarget(mapRef.current ?? undefined);
    return () => map.setTarget(undefined);
  }, [map]);

  // The map element got a new height
  useEffect(() => {
    map.updateSize();
  }, [map, mapHeight]);

  // The chosen map over OpenStreetMap
  useEffect(() => {
    tileLayer.setSource(layer ? new XYZ({ url: layer.urlTemplate }) : null);
    tileLayer.setMinZoom(Math.min(layer?.minZoomLevel ?? 0, 13));
    tileLayer.setMaxZoom((layer?.maxZoomLevel ?? 17) + 1);
  }, [layer, tileLayer]);

  // The areas, the newest on top, the one that is changed is in the edit layer
  useEffect(() => {
    areaSource.clear();
    [...layerAreas]
      .sort((a, b) => a.year - b.year)
      .filter(area => area.areaId !== editing?.areaId)
      .forEach((area, index) => {
        const feature = new Feature(new Polygon([ringOf(area.polygon)]));
        feature.setId(area.areaId);
        feature.setStyle(
          new Style({
            zIndex: index,
            stroke: new Stroke({ color: yearColor(area.year, from, to), width: 2 }),
            fill: new Fill({ color: yearColor(area.year, from, to, 0.18) }),
            text: new Text({
              text: area.name ? `${area.year}\n${area.name}` : String(area.year),
              font: 'bold 14px sans-serif',
              fill: new Fill({ color: yearColor(area.year, from, to) }),
              stroke: new Stroke({ color: '#ffffff', width: 3 }),
              overflow: true
            })
          })
        );
        areaSource.addFeature(feature);
      });
  }, [areaSource, editing?.areaId, from, layerAreas, to]);

  // Zoomed to the areas of the map (or the map) when it is shown
  useEffect(() => {
    if (fittedLayer.current === layerId) return;
    // The size of the map element, it is just put in the page
    map.updateSize();
    const size = map.getSize();
    const extent = areaSource.getFeatures().length > 0 ? areaSource.getExtent() : undefined;
    const full = layer?.fullExtent;
    const target =
      extent ??
      (full && full.xmax > full.xmin
        ? [mercatorX(full.xmin), mercatorY(full.ymin), mercatorX(full.xmax), mercatorY(full.ymax)]
        : undefined);
    if (!target) return;
    map.getView().fit(target, { size, padding: [24, 24, 24, 24], maxZoom: 16 });
    fittedLayer.current = layerId;
  }, [areaSource, layer, layerAreas, layerId, map]);

  // Drawing a new area: a corner per click, double-click the last one, Esc cancels
  useEffect(() => {
    if (!drawing) return;
    const draw = new Draw({ type: 'Polygon' });
    draw.on('drawend', (event: DrawEvent) => {
      editSource.clear();
      editSource.addFeature(event.feature as Feature<Polygon>);
      setEditing({ areaId: 0, name: '', year: new Date().getFullYear() });
      setDrawing(false);
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        draw.abortDrawing();
        setDrawing(false);
      }
    };
    map.addInteraction(draw);
    document.addEventListener('keydown', onKey);
    return () => {
      map.removeInteraction(draw);
      document.removeEventListener('keydown', onKey);
    };
  }, [drawing, editSource, map]);

  // The corners of the area that is changed can be dragged
  useEffect(() => {
    const modify = new Modify({ source: editSource });
    map.addInteraction(modify);
    return () => {
      map.removeInteraction(modify);
    };
  }, [editSource, map]);

  const startEdit = (area: IMapArea) => {
    editSource.clear();
    const feature = new Feature(new Polygon([ringOf(area.polygon)]));
    editSource.addFeature(feature);
    setDrawing(false);
    setEditing({ areaId: area.areaId, name: area.name, year: area.year });
  };

  const zoomTo = (area: IMapArea) => {
    const ring = ringOf(area.polygon);
    if (ring.length === 0) return;
    const xs = ring.map(point => point[0]);
    const ys = ring.map(point => point[1]);
    map.getView().fit([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], {
      padding: [24, 24, 24, 24],
      maxZoom: 17,
      duration: 300
    });
  };

  // A click on an area changes it (not while drawing or changing another)
  useEffect(() => {
    const onClick = (event: MapBrowserEvent) => {
      if (editingRef.current) return;
      const feature = map.forEachFeatureAtPixel(event.pixel, f => f, {
        layerFilter: l => l.getSource() === areaSource
      });
      const area = feature ? layerAreas.find(a => a.areaId === feature.getId()) : undefined;
      if (area) startEdit(area);
    };
    map.on('singleclick', onClick);
    return () => map.un('singleclick', onClick);
    // startEdit only uses stable things
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaSource, layerAreas, map]);

  const cancelEdit = () => {
    editSource.clear();
    setEditing(undefined);
  };

  const failed = (e: unknown) => messageApi.error(t('mapExport.SaveFailed', { error: errorText(e) }), 8);

  const saveArea = () => {
    const feature = editSource.getFeatures()[0];
    if (!editing || !feature || !editing.year) return;
    setSaving(true);
    post<{ areas: IMapArea[] }>({
      iType: 'SAVE_AREA',
      areaId: editing.areaId,
      layerId,
      name: editing.name.trim(),
      year: editing.year,
      polygon: polygonOf(feature)
    })
      .then(response => {
        if (response) onAreas(response.areas);
        cancelEdit();
        messageApi.success(t('mapExport.Saved'));
      })
      .catch(failed)
      .finally(() => setSaving(false));
  };

  const deleteArea = (area: IMapArea) =>
    post<{ areas: IMapArea[] }>({ iType: 'DELETE_AREA', areaId: area.areaId })
      .then(response => {
        if (response) onAreas(response.areas);
        if (editing?.areaId === area.areaId) cancelEdit();
      })
      .catch(failed);

  // The saved club in the copyright (set on the tab Prices)
  const club = yearSettings.clubName.trim() || defaultClubName;
  // What the buyers see in the first step
  const buyersSee = layers
    .map(l => {
      const layerYears = areas.filter(area => area.layerId === l.id).map(area => area.year);
      if (layerYears.length === 0) return null;
      const [key, values] = drawnYearsText(
        { from: Math.min(...layerYears), to: Math.max(...layerYears) },
        layers.length > 1 ? l.title : undefined
      );
      return t(key, values);
    })
    .filter((text): text is string => !!text);

  return (
    <Space vertical style={{ width: '100%' }}>
      {contextHolder}
      {!areasTable ? <Alert showIcon type="error" title={t('mapExport.AreasTableMissing')} /> : null}
      <Typography.Text type="secondary">{t('mapExport.MapAreasInfo', { club: club || '…' })}</Typography.Text>
      {buyersSee.length > 0 ? (
        <Alert showIcon type="info" title={t('mapExport.BuyersSee', { text: buyersSee.join(', ') })} />
      ) : null}
      <Space wrap>
        {layers.length > 1 ? (
          <Select
            aria-label={t('mapExport.Map')}
            style={{ minWidth: 200 }}
            value={layerId}
            options={layers.map(l => ({ value: l.id, label: l.title }))}
            onChange={value => {
              cancelEdit();
              setChosenLayerId(value);
            }}
          />
        ) : null}
        <Button
          type={drawing ? 'default' : 'primary'}
          icon={<FormOutlined />}
          disabled={!areasTable || !!editing}
          onClick={() => setDrawing(!drawing)}
        >
          {drawing ? t('mapExport.Cancel') : t('mapExport.DrawArea')}
        </Button>
        {drawing ? <Typography.Text type="secondary">{t('mapExport.DrawAreaHelp')}</Typography.Text> : null}
      </Space>
      <Row gutter={[16, 12]}>
        <Col xs={24} lg={16}>
          <MapDiv ref={mapRef} style={mapHeight ? { height: mapHeight } : undefined} />
        </Col>
        <Col ref={listRef} xs={24} lg={8}>
          {editing ? (
            <Card size="small" title={editing.areaId ? t('mapExport.Area') : t('mapExport.NewArea')}>
              <Typography.Paragraph type="secondary">{t('mapExport.EditAreaHelp')}</Typography.Paragraph>
              <Form layout="vertical">
                <Form.Item required label={t('mapExport.AreaYear')}>
                  <InputNumber
                    min={1900}
                    max={2100}
                    value={editing.year}
                    style={{ width: 120 }}
                    onChange={year => setEditing({ ...editing, year: year === null ? null : Number(year) })}
                  />
                </Form.Item>
                <Form.Item label={t('mapExport.AreaName')}>
                  <Input
                    value={editing.name}
                    maxLength={128}
                    onChange={e => setEditing({ ...editing, name: e.target.value })}
                  />
                </Form.Item>
                <Space wrap>
                  <Button type="primary" loading={saving} disabled={!editing.year} onClick={saveArea}>
                    {t('common.Save')}
                  </Button>
                  <Button onClick={cancelEdit}>{t('mapExport.Cancel')}</Button>
                </Space>
              </Form>
            </Card>
          ) : null}
          <Table<IMapArea>
            size="small"
            rowKey="areaId"
            pagination={false}
            scroll={listHeight ? { y: listHeight } : undefined}
            dataSource={[...layerAreas].sort((a, b) => b.year - a.year || a.name.localeCompare(b.name))}
            style={{ marginTop: editing ? 12 : 0 }}
            locale={{ emptyText: t('mapExport.NoAreas') }}
            columns={[
              {
                title: t('mapExport.AreaYear'),
                key: 'year',
                render: (_, area) => (
                  <Typography.Text strong style={{ color: yearColor(area.year, from, to) }}>
                    {area.year}
                  </Typography.Text>
                )
              },
              { title: t('mapExport.AreaName'), dataIndex: 'name', key: 'name' },
              {
                key: 'actions',
                align: 'right',
                render: (_, area) => (
                  <Space size={0}>
                    <Button
                      size="small"
                      type="text"
                      icon={<AimOutlined />}
                      aria-label={t('mapExport.ZoomTo')}
                      title={t('mapExport.ZoomTo')}
                      onClick={() => zoomTo(area)}
                    />
                    <Button
                      size="small"
                      type="text"
                      icon={<EditOutlined />}
                      aria-label={t('common.Edit')}
                      title={t('common.Edit')}
                      disabled={drawing || (!!editing && editing.areaId !== area.areaId)}
                      onClick={() => {
                        startEdit(area);
                        zoomTo(area);
                      }}
                    />
                    <Popconfirm
                      title={t('mapExport.DeleteAreaConfirm', { name: area.name || area.year })}
                      onConfirm={() => deleteArea(area)}
                    >
                      <Button
                        danger
                        size="small"
                        type="text"
                        icon={<DeleteOutlined />}
                        aria-label={t('mapExport.DeleteArea')}
                        title={t('mapExport.DeleteArea')}
                      />
                    </Popconfirm>
                  </Space>
                )
              }
            ]}
          />
        </Col>
      </Row>
    </Space>
  );
};

export default MapAreasAdmin;
