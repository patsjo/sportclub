// The pages of a map with running or ski tracks, placed as the pages of a course (courseLayout.ts): all tracks together
// on as few pages as possible (else a part for each track centre, when they are too far apart), or one track per page
// (a part for each track), split in pieces or a grid when a part doesn't fit on one page, with the legend of the tracks
// in a corner of each page where it covers as little of the tracks as possible. Runs in the browser (canvas).
import { IMapExportTrack, IMapLayout, IMapTrackPage, MapOrientation, MapPaper } from '../../models/mapExportModel';
import { mercatorX, mercatorY } from './mapExportHelper';
import { autoCourseLayout, CourseInk, ILayoutOptions, IPrintPart, largestMapMm } from './ocad/courseLayout';

/** All chosen tracks together on the pages, or one track per page */
export type TrackPagesMode = 'TOGETHER' | 'EACH';

/** The chosen tracks in their order, grouped by the track centre (in the order the centres first come) */
export const trackGroups = (tracks: IMapExportTrack[], trackIds: string[]) =>
  tracks
    .filter(track => trackIds.includes(track.trackId))
    .reduce<IMapExportTrack[][]>((groups, track) => {
      const group = groups.find(g => g[0].trackCenter === track.trackCenter);
      if (group) group.push(track);
      else groups.push([track]);
      return groups;
    }, []);

/**
 * The tracks of each group as a part of a course: the lines (2 mm wide whatever the scale) in Google Mercator from the
 * origin (y down), the extent, and the legend (a row for each track) only in a corner
 */
export const trackParts = (groups: IMapExportTrack[][]): { parts: IPrintPart[]; origin: [number, number] } => {
  const all = groups.flat().flatMap(track => track.path.map(([lng, lat]) => [mercatorX(lng), mercatorY(lat)]));
  const origin: [number, number] = [Math.min(...all.map(p => p[0])), Math.max(...all.map(p => p[1]))];
  const parts = groups.map((group): IPrintPart => {
    const points = group.flatMap(track => track.path.map(([lng, lat]) => [mercatorX(lng), mercatorY(lat)]));
    const extent: [number, number, number, number] = [
      Math.min(...points.map(p => p[0])),
      Math.min(...points.map(p => p[1])),
      Math.max(...points.map(p => p[0])),
      Math.max(...points.map(p => p[1]))
    ];
    const svg = group
      .map(
        track =>
          `<polyline fill="none" stroke="#000000" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" ` +
          `vector-effect="non-scaling-stroke" points="${track.path
            .map(
              ([lng, lat]) => `${(mercatorX(lng) - origin[0]).toFixed(1)},${(origin[1] - mercatorY(lat)).toFixed(1)}`
            )
            .join(' ')}"/>`
      )
      .join('');
    return { extent, svg, description: { svg: '', rows: group.length, corner: true } };
  });
  return { parts, origin };
};

/**
 * The pages around the chosen tracks on the paper in the scale, in the orientation when it is given, with the
 * layouts of the frame. Null when they don't fit on the most pages.
 */
/** The tracks on the same pages: each track, or all together, or (when they don't fit together) each track centre */
export const trackPageGroups = (tracks: IMapExportTrack[], trackIds: string[], mode: TrackPagesMode) => {
  const chosen = tracks.filter(track => trackIds.includes(track.trackId));
  if (chosen.length === 0) return [];
  if (mode === 'EACH') return [chosen.map(track => [track])];
  const byCenter = trackGroups(tracks, trackIds);
  return byCenter.length > 1 ? [[chosen], byCenter] : [[chosen]];
};

export const autoTrackPages = async (
  tracks: IMapExportTrack[],
  trackIds: string[],
  mode: TrackPagesMode,
  scale: number,
  paper: MapPaper,
  frameLayouts: IMapLayout[],
  options: ILayoutOptions,
  orientation?: MapOrientation
): Promise<IMapTrackPage[] | null> => {
  for (const groups of trackPageGroups(tracks, trackIds, mode)) {
    const { parts, origin } = trackParts(groups);
    const ink = new CourseInk(parts, origin, largestMapMm(frameLayouts));
    const layout = await autoCourseLayout(parts, ink, scale, paper, frameLayouts, options, orientation);
    // At most the pages of the map without a course for each part
    if (
      !layout ||
      groups.some(
        (_, part) => layout.pages.filter(page => page.part === part).length > options.maxCols * options.maxRows
      )
    )
      continue;
    return layout.pages.map(page => ({
      part: page.part,
      orientation: page.orientation ?? layout.orientation,
      x: page.x,
      y: page.y,
      legend: page.description,
      trackIds: groups[page.part].map(track => track.trackId)
    }));
  }
  return null;
};
