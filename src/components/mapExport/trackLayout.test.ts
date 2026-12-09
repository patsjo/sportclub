import { describe, expect, it } from 'vitest';
import { IMapExportTrack } from '../../models/mapExportModel';
import { mercatorX, mercatorY } from './mapExportHelper';
import { trackGroups, trackPageGroups, trackParts } from './trackLayout';

const track = (trackId: string, trackCenter: string, path: [number, number][]): IMapExportTrack => ({
  trackId,
  name: `Spår ${trackId}`,
  trackCenter,
  color: '#a00000',
  symbolSvg: null,
  length: 1000,
  path
});

const tracks = [
  track('1', 'Mörkeryd', [
    [15.0, 56.8],
    [15.01, 56.81]
  ]),
  track('2', 'Skatelöv', [
    [14.6, 56.9],
    [14.61, 56.91]
  ]),
  track('3', 'Mörkeryd', [
    [15.02, 56.8],
    [15.03, 56.82]
  ])
];

describe('trackGroups', () => {
  it('groups the chosen tracks by track centre in their order', () => {
    expect(trackGroups(tracks, ['3', '2', '1']).map(group => group.map(t => t.trackId))).toEqual([['1', '3'], ['2']]);
  });

  it('leaves out the tracks that are not chosen', () => {
    expect(trackGroups(tracks, ['3']).map(group => group.map(t => t.trackId))).toEqual([['3']]);
    expect(trackGroups(tracks, [])).toEqual([]);
  });
});

describe('trackParts', () => {
  it('makes a part of each track centre with a legend row for each track, only in a corner', () => {
    const { parts, origin } = trackParts(trackGroups(tracks, ['1', '2', '3']));
    expect(parts).toHaveLength(2);
    expect(parts[0].description).toEqual({ svg: '', rows: 2, corner: true });
    expect(parts[1].description).toEqual({ svg: '', rows: 1, corner: true });
    // The upper left corner of all tracks
    expect(origin[0]).toBeCloseTo(mercatorX(14.6));
    expect(origin[1]).toBeCloseTo(mercatorY(56.91));
    // The extent of the tracks of the part (left, bottom, right, top)
    expect(parts[0].extent[0]).toBeCloseTo(mercatorX(15.0));
    expect(parts[0].extent[1]).toBeCloseTo(mercatorY(56.8));
    expect(parts[0].extent[2]).toBeCloseTo(mercatorX(15.03));
    expect(parts[0].extent[3]).toBeCloseTo(mercatorY(56.82));
    // A line of each track, as wide on the paper whatever the scale
    expect(parts[0].svg.match(/<polyline /g)).toHaveLength(2);
    expect(parts[0].svg).toContain('vector-effect="non-scaling-stroke"');
  });
});

describe('trackPageGroups', () => {
  const ids = (choices: IMapExportTrack[][][]) => choices.map(groups => groups.map(group => group.map(t => t.trackId)));

  it('tries all tracks together first, then each track centre', () => {
    expect(ids(trackPageGroups(tracks, ['1', '2', '3'], 'TOGETHER'))).toEqual([[['1', '2', '3']], [['1', '3'], ['2']]]);
  });

  it('has only all together when the tracks have one centre', () => {
    expect(ids(trackPageGroups(tracks, ['1', '3'], 'TOGETHER'))).toEqual([[['1', '3']]]);
  });

  it('puts each track on pages of its own', () => {
    expect(ids(trackPageGroups(tracks, ['3', '1'], 'EACH'))).toEqual([[['1'], ['3']]]);
  });

  it('has nothing when no track is chosen', () => {
    expect(trackPageGroups(tracks, [], 'TOGETHER')).toEqual([]);
  });
});
