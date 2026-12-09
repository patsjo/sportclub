import { Collection, Feature, Map, MapBrowserEvent, View } from 'ol';
import { defaults as defaultControls } from 'ol/control';
import { Circle, LineString, Polygon } from 'ol/geom';
import { Translate } from 'ol/interaction';
import { Image as ImageLayer, Tile as TileLayer, Vector as VectorLayer } from 'ol/layer';
import { ImageStatic, OSM, XYZ } from 'ol/source';
import VectorSource from 'ol/source/Vector';
import { Fill, Stroke, Style, Text } from 'ol/style';
import { useEffect, useMemo, useRef } from 'react';
import { styled } from 'styled-components';
import { IMapCourse, IMapExportTrack, IMapLayout } from '../../models/mapExportModel';
import { IMapTileLayerProps } from '../../models/mobxClubModel';
import { gridPages, IGridPage, latOf, lngOf, mercatorX, mercatorY } from './mapExportHelper';

const courseColor = '#A626FF';

const MapDiv = styled.div`
  width: 100%;
  /* What is left in the wizard under the choices. dvh is the visible height on a phone (vh includes the area behind
     the browser bars), vh is the fallback. */
  height: calc(100vh - 340px);
  height: calc(100dvh - 340px);
  min-height: 280px;
  border: 1px solid #d9d9d9;
  border-radius: 6px;
  overflow: hidden;
`;

interface IExtentMapProps {
  layer?: IMapTileLayerProps;
  layout: IMapLayout;
  scale: number;
  lng: number;
  lat: number;
  cols: number;
  rows: number;
  overlapMm: number;
  course?: IMapCourse;
  /** The diameter of the control circle (mm) */
  circleMm: number;
  /** The url of the small course PNG */
  courseOverviewUrl?: string;
  /** How much of each page has the map in the chosen quality (0-1), from the server */
  coverage?: number[];
  /** A text under the number of each page, e.g. the years its maps are drawn */
  pageNotes?: string[];
  /** The text on a page without the map */
  noMapText: string;
  onMove: (lng: number, lat: number) => void;
  /** Pages placed elsewhere (around the tracks) instead of the grid, they can't be moved */
  fixedPages?: IGridPage[];
  /** The running and ski tracks on the map, in their colours */
  tracks?: IMapExportTrack[];
}

// Blue, red when there is no map on the page
const pageStyle = (label: string, empty: boolean) =>
  new Style({
    stroke: new Stroke({ color: empty ? '#cf1322' : '#1f4fcf', width: 2 }),
    fill: new Fill({ color: empty ? 'rgba(207, 19, 34, 0.25)' : 'rgba(88, 130, 228, 0.15)' }),
    text: new Text({
      text: label,
      font: 'bold 18px sans-serif',
      fill: new Fill({ color: empty ? '#cf1322' : '#1f4fcf' }),
      stroke: new Stroke({ color: '#ffffff', width: 3 })
    })
  });

/** The map where the pages are chosen: the pages can be dragged, or moved to where the map is clicked */
const ExtentMap = ({
  layer,
  layout,
  scale,
  lng,
  lat,
  cols,
  rows,
  overlapMm,
  course,
  circleMm,
  courseOverviewUrl,
  coverage,
  pageNotes,
  noMapText,
  onMove,
  fixedPages,
  tracks
}: IExtentMapProps) => {
  const mapRef = useRef<HTMLDivElement>(null);
  const onMoveRef = useRef(onMove);
  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);
  const pageFeatures = useMemo(() => new Collection<Feature<Polygon>>(), []);
  const pageSource = useMemo(() => new VectorSource<Feature<Polygon>>({ features: pageFeatures }), [pageFeatures]);
  const courseSource = useMemo(() => new VectorSource(), []);
  const courseImageLayer = useMemo(() => new ImageLayer({ opacity: 0.9 }), []);
  const tileLayer = useMemo(() => new TileLayer(), []);
  const fitted = useRef(false);
  const trackSource = useMemo(() => new VectorSource(), []);
  const movable = !fixedPages;

  const map = useMemo(() => {
    const newMap = new Map({
      controls: defaultControls({ zoom: true, rotate: false, attribution: false }),
      layers: [
        new TileLayer({ source: new OSM() }),
        tileLayer,
        courseImageLayer,
        new VectorLayer({ source: courseSource }),
        new VectorLayer({ source: trackSource }),
        new VectorLayer({ source: pageSource })
      ],
      view: new View({ center: [mercatorX(lng), mercatorY(lat)], zoom: 14, maxZoom: 19 })
    });
    return newMap;
    // The map is made once, the layer is changed below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The chosen map
  useEffect(() => {
    tileLayer.setSource(layer ? new XYZ({ url: layer.urlTemplate }) : null);
    tileLayer.setMinZoom(Math.min(layer?.minZoomLevel ?? 0, 13));
    tileLayer.setMaxZoom((layer?.maxZoomLevel ?? 17) + 1);
  }, [layer, tileLayer]);

  useEffect(() => {
    map.setTarget(mapRef.current ?? undefined);
    return () => map.setTarget(undefined);
  }, [map]);

  // The pages are dragged, or moved to where the map is clicked
  useEffect(() => {
    if (!movable) return;
    const translate = new Translate({ features: pageFeatures });
    translate.on('translateend', () => {
      const extent = pageSource.getExtent();
      if (!extent) return;
      onMoveRef.current(lngOf((extent[0] + extent[2]) / 2), latOf((extent[1] + extent[3]) / 2));
    });
    map.addInteraction(translate);
    const onClick = (event: MapBrowserEvent) => {
      if (map.hasFeatureAtPixel(event.pixel, { layerFilter: l => l.getSource() === pageSource })) return;
      onMoveRef.current(lngOf(event.coordinate[0]), latOf(event.coordinate[1]));
    };
    map.on('singleclick', onClick);
    return () => {
      map.removeInteraction(translate);
      map.un('singleclick', onClick);
    };
  }, [map, movable, pageFeatures, pageSource]);

  // The notes as one text, the array is new every time the parent renders
  const notesKey = pageNotes?.join('\u0001') ?? '';

  // The pages
  useEffect(() => {
    const notes = notesKey.split('\u0001');
    const pages = fixedPages ?? gridPages(layout, scale, lng, lat, cols, rows, overlapMm);
    pageFeatures.clear();
    pages.forEach(page => {
      const feature = new Feature(
        new Polygon([
          [
            [page.left, page.top],
            [page.right, page.top],
            [page.right, page.bottom],
            [page.left, page.bottom],
            [page.left, page.top]
          ]
        ])
      );
      const empty = coverage?.[page.index] === 0;
      const label = [
        [pages.length > 1 ? String(page.index + 1) : '', empty ? noMapText : ''].filter(text => text).join(' '),
        notes[page.index] ?? ''
      ]
        .filter(text => text)
        .join('\n');
      feature.setStyle(pageStyle(label, empty));
      pageFeatures.push(feature);
    });
    const extent = pageSource.getExtent();
    if (!extent || pages.length === 0) return;
    const view = map.getView();
    // Zoomed to the pages the first time, and when they don't fit in the map any more
    const size = map.getSize();
    const visible = size ? view.calculateExtent(size) : undefined;
    const outside =
      !visible || extent[0] < visible[0] || extent[1] < visible[1] || extent[2] > visible[2] || extent[3] > visible[3];
    if (!fitted.current || outside) {
      view.fit(extent, { padding: [24, 24, 24, 24], maxZoom: 17, duration: fitted.current ? 300 : 0 });
      fitted.current = true;
    }
  }, [
    cols,
    coverage,
    fixedPages,
    layout,
    lat,
    lng,
    map,
    noMapText,
    overlapMm,
    notesKey,
    pageFeatures,
    pageSource,
    rows,
    scale
  ]);

  // The tracks, two lines in the colour of each as on the map of the club
  useEffect(() => {
    trackSource.clear();
    (tracks ?? []).forEach(track => {
      const line = new Feature(new LineString(track.path.map(([x, y]) => [mercatorX(x), mercatorY(y)])));
      line.setStyle([
        new Style({ stroke: new Stroke({ color: track.color, width: 2, offset: -3 }) }),
        new Style({ stroke: new Stroke({ color: track.color, width: 2, offset: 3 }) })
      ]);
      trackSource.addFeature(line);
    });
  }, [trackSource, tracks]);

  // The course, the controls in purple (XML) or the small image (PNG)
  useEffect(() => {
    courseSource.clear();
    courseImageLayer.setSource(null);
    if (!course) return;
    if (course.sourceType === 'PNG' && course.image && courseOverviewUrl) {
      const { left, top, pixelSize, width, height } = course.image;
      courseImageLayer.setSource(
        new ImageStatic({
          url: courseOverviewUrl,
          imageExtent: [left, top - height * pixelSize, left + width * pixelSize, top]
        })
      );
      return;
    }
    const stroke = new Stroke({ color: courseColor, width: 2 });
    const style = new Style({ stroke });
    const points = course.controls.map(control => [mercatorX(control.lng), mercatorY(control.lat)]);
    if (points.length > 1) {
      const line = new Feature(new LineString(points));
      line.setStyle(style);
      courseSource.addFeature(line);
    }
    const radius = ((circleMm / 2) * scale) / 1000 / Math.cos((lat * Math.PI) / 180);
    course.controls.forEach((control, index) => {
      if (control.type !== 'CONTROL' && control.type !== 'FINISH') return;
      const circle = new Feature(new Circle(points[index], radius));
      circle.setStyle(new Style({ stroke, fill: new Fill({ color: 'rgba(255, 255, 255, 0.4)' }) }));
      courseSource.addFeature(circle);
    });
  }, [circleMm, course, courseImageLayer, courseOverviewUrl, courseSource, lat, scale]);

  return <MapDiv ref={mapRef} />;
};

export default ExtentMap;
