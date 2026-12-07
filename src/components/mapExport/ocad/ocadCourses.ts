// The courses of an OCAD course setting file (.ocd) as SVG, drawn as OCAD draws them: the symbols of the file, the
// course lines and numbers where the course setter put them. A course with map exchanges ("x" in the course) gets one
// SVG for each part. The SVG is in Google Mercator meters from an origin, the y axis down, so the server can place it
// on any page (symbols get the size of the scale of the file, larger when printed in a larger scale, as in OCAD).
import { gridToMercator } from './gridProjection';
import { drawNumber, drawObject, drawStraightLeg, Drawing, Point } from './ocadDrawing';
import {
  DescriptionRow,
  drawDescription,
  drawRelayDescriptionRows,
  IDescriptionColumns,
  IOcadDescription
} from './ocadDescription';
import { IOcdObject, parseParameterString, readOcdFile } from './ocdFile';
import {
  IRelayCourse,
  IRelayStructure,
  parseRelay,
  relayDescription,
  relayPath,
  relayPathLength,
  RelayNode,
  relayTeams,
  tokenKind
} from './relay';

export interface IOcadCoursePart {
  /** What is drawn of the course in the part, in Google Mercator (left, bottom, right, top) */
  extent: [number, number, number, number];
  /** SVG elements in meters from the origin: x = mercator x - origin x, y = origin y - mercator y */
  svg: string;
  /** The control description of the part */
  description?: IOcadDescription;
  /** The start, the controls and the finish in the order of the course, Google Mercator */
  points?: [number, number][];
}

export interface IOcadCourse {
  name: string;
  /** Meters, straight from control to control */
  length: number;
  climb: number;
  controls: number;
  hasStart: boolean;
  parts: IOcadCoursePart[];
  /** A relay course (forks, leg variations): the parts have all variants, each map is drawn by the server */
  relay?: IRelayCourse;
}

export interface IOcadCourses {
  scale: number;
  /** Google Mercator meters, whole kilometres */
  origin: [number, number];
  courses: IOcadCourse[];
  /** What isn't drawn as in OCAD, e.g. a kind of symbol */
  warnings: string[];
}

interface IToken {
  kind: string;
  code: string;
}

/** The layout objects of a course: the pieces of the leg from each control, its number, the rest */
interface ICourseLayout {
  legs: Map<string, IOcdObject[]>;
  numbers: Map<string, IOcdObject[]>;
  other: IOcdObject[];
}

// Course symbols that aren't drawn: the control description, texts, the white background, registration marks
const skippedSymbols = [720, 721, 722, 723, 724, 750, 760];
// The objects of a course setting object: start, control, finish, marked route
const tokenKinds: Record<string, string> = { s: 's', c: 'c', f: 'f', m: 'm' };

/** A control code without the zeros before it */
const codeKey = (code: string) => code.replace(/^0+(?=.)/, '');

const isCourseSymbol = (symbol: number) =>
  symbol >= 700000 && symbol < 800000 && !skippedSymbols.includes(Math.floor(symbol / 1000));

const distanceToSegment = ([x, y]: Point, [x0, y0]: Point, [x1, y1]: Point) => {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / length2));
  return Math.hypot(x - x0 - t * dx, y - y0 - t * dy);
};

/** The courses of the OCAD file */
export const readOcadCourses = (buffer: ArrayBuffer): IOcadCourses => {
  const file = readOcdFile(buffer);
  const warnings = new Map<string, number>();
  const warn = (text: string) => warnings.set(text, (warnings.get(text) ?? 0) + 1);
  const g = file.georeference;
  if (!g.r || !g.i) throw new Error('The map in the OCAD file is not georeferenced');
  const project = gridToMercator(g.i);
  const s = g.m / 100000;
  const a = (g.a * Math.PI) / 180;
  const mercator = (x: number, y: number) =>
    project(s * (Math.cos(a) * x + Math.sin(a) * y) + g.x, s * (-Math.sin(a) * x + Math.cos(a) * y) + g.y);

  const statusOk = (o: IOcdObject) => o.status === 1 || o.status === 2;
  const symbolOf = (o: IOcdObject) => file.symbols.get(o.symbol);

  // The course setting objects: "1031\tYc" is the control 31
  const courseObjects = new Map<string, IOcdObject[]>();
  // The layout of each course: the pieces of the leg from a control ("Men\tf31"), the number ("Men\td31")
  const layouts = new Map<string, ICourseLayout>();
  // Course symbols on the map, on all courses (e.g. forbidden areas)
  const generic: IOcdObject[] = [];
  file.objects.forEach(o => {
    if (!statusOk(o) || !isCourseSymbol(o.symbol)) return;
    if (o.viewType === 1) {
      const [first, values] = parseParameterString(o.courseString);
      const kind = values.find(([key]) => key === 'Y')?.[1];
      if (!kind) return;
      // The type and the code with zeros before it: "1031" is the control 31, "00S1" the start S1
      const key = `${kind}:${codeKey(first.slice(1))}`;
      courseObjects.set(key, [...(courseObjects.get(key) ?? []), o]);
    } else if (o.viewType === 2) {
      const [course, values] = parseParameterString(o.courseString);
      const layout: ICourseLayout = layouts.get(course) ?? { legs: new Map(), numbers: new Map(), other: [] };
      layouts.set(course, layout);
      const [key, code] = values[0] ?? ['', ''];
      const list = key === 'f' ? layout.legs : key === 'd' ? layout.numbers : null;
      if (list) list.set(code, [...(list.get(code) ?? []), o]);
      else layout.other.push(o);
    } else if (o.viewType === 0 && o.status === 1 && !symbolOf(o)?.status) {
      generic.push(o);
    }
  });
  const positionOf = (token: IToken): Point | null => {
    const o = courseObjects.get(`${token.kind}:${codeKey(token.code)}`)?.find(object => object.coords.length > 0);
    return o ? [o.coords[0].x, o.coords[0].y] : null;
  };
  // Where a leg starts: at the end of a marked route
  const endOf = (token: IToken): Point | null => {
    if (token.kind !== 'm') return positionOf(token);
    const o = courseObjects.get(`m:${codeKey(token.code)}`)?.find(object => object.coords.length > 0);
    return o ? [o.coords[o.coords.length - 1].x, o.coords[o.coords.length - 1].y] : null;
  };
  // How far from the point a leg starts or ends: the size of its symbol (none at a marked route)
  const radiusOf = (token: IToken) => {
    if (token.kind === 'm') return 0;
    const symbol = file.symbols.get(courseObjects.get(`${token.kind}:${codeKey(token.code)}`)?.[0]?.symbol ?? 0);
    return (symbol?.elements ?? []).reduce(
      (radius, element) =>
        Math.max(
          radius,
          element.diameter / 2 + element.width / 2,
          ...element.coords.map(point => Math.hypot(point.x, point.y) + element.width / 2)
        ),
      0
    );
  };

  // The control description of a start or control: the symbols of the columns C-H and the code
  const objectValues = (token: IToken) => {
    // The object with the most of the description, when there are more than one
    const o = (courseObjects.get(`${token.kind}:${codeKey(token.code)}`) ?? []).reduce<IOcdObject | null>(
      (best, object) => (!best || object.courseString.length > best.courseString.length ? object : best),
      null
    );
    return o ? parseParameterString(o.courseString)[1] : [];
  };
  const columnsOf = (token: IToken): IDescriptionColumns => {
    const values = objectValues(token);
    const get = (key: string) => values.find(([k]) => k === key)?.[1] || undefined;
    return { C: get('c'), D: get('d'), E: get('e'), F: get('s'), G: get('g'), H: get('h') };
  };
  const codeOf = (token: IToken) => objectValues(token).find(([k]) => k === 'a')?.[1] || codeKey(token.code);
  // The length of a marked route on the ground
  const markedLength = (token: IToken) => {
    const coords =
      courseObjects.get(`m:${codeKey(token.code)}`)?.find(object => object.coords.length > 0)?.coords ?? [];
    let paper = 0;
    for (let i = 1; i < coords.length; i++)
      paper += Math.hypot(coords[i].x - coords[i - 1].x, coords[i].y - coords[i - 1].y);
    return (paper * g.m) / 100000;
  };
  // The key of a token of a relay course ("c:38"), the code without the zeros before it, only letters, digits, _ . -
  const relayTokens = new Map<string, IToken>();
  const relayKey = (kind: string, code: string) => {
    const key = `${kind}:${codeKey(code).replace(/[^A-Za-z0-9_.-]/g, '_')}`;
    if (!relayTokens.has(key)) relayTokens.set(key, { kind, code });
    return key;
  };
  const settings = file.strings.find(string => string.type === 1031);
  const eventName = settings ? (parseParameterString(settings.text)[1].find(([key]) => key === 'e')?.[1] ?? '') : '';

  // The courses, the parts split at the map exchanges
  const courseStrings = file.strings
    .filter(string => string.type === 2)
    .map(string => {
      const [name, values] = parseParameterString(string.text);
      const parts: IToken[][] = [[]];
      let climb = 0;
      values.forEach(([key, value]) => {
        if (key === 'x') parts.push([]);
        else if (tokenKinds[key]) parts[parts.length - 1].push({ kind: tokenKinds[key], code: value });
        else if (key === 'C') climb = parseInt(value, 10) || 0;
      });
      return { name, climb, parts: parts.filter(part => part.length > 0), relay: parseRelay(values, relayKey, warn) };
    })
    .filter(course => course.name && course.parts.length > 0);
  if (courseStrings.length === 0) throw new Error('No courses in the OCAD file');

  // The origin and the size of the symbols in the middle of the courses
  const allPoints = courseStrings.flatMap(course => course.parts.flat().map(positionOf)).filter((p): p is Point => !!p);
  if (allPoints.length === 0) throw new Error('No controls in the OCAD file');
  const cx = allPoints.reduce((sum, p) => sum + p[0], 0) / allPoints.length;
  const cy = allPoints.reduce((sum, p) => sum + p[1], 0) / allPoints.length;
  const [mx, my] = mercator(cx, cy);
  const origin: [number, number] = [Math.round(mx / 1000) * 1000, Math.round(my / 1000) * 1000];
  const local = (x: number, y: number): Point => {
    const [ex, ny] = mercator(x, y);
    return [ex - origin[0], origin[1] - ny];
  };
  const [x0, y0] = local(cx, cy);
  const [x1, y1] = local(cx + 1000, cy);
  const k = Math.hypot(x1 - x0, y1 - y0) / 1000;

  // A relay course: every part with all its variants, each control, leg and number tagged so the server can draw the
  // map of a team on a leg (see relay.ts)
  const relayCourse = (name: string, climb: number, structure: IRelayStructure): IOcadCourse => {
    const tokenOf = (key: string) => relayTokens.get(key)!;
    const layout = layouts.get(name);
    // The parts: split at the map exchanges
    const segments: RelayNode[][] = [[]];
    structure.nodes.forEach(node => (node === 'x' ? segments.push([]) : segments[segments.length - 1].push(node)));
    // What follows what: the tokens (the legs, in a part) and the points (the start triangle, the lengths, also over a
    // map exchange)
    const tokenPairs = new Set<string>();
    const pointPairs = new Set<string>();
    type Before = { tokens: string[]; points: string[] };
    const follow = (nodes: RelayNode[], before: Before): Before => {
      let state = before;
      nodes.forEach(node => {
        if (typeof node === 'string') {
          if (node === 'x') {
            state = { tokens: [], points: state.points };
            return;
          }
          state.tokens.forEach(t => tokenPairs.add(`${t}>${node}`));
          if (tokenKind(node) === 'm') state = { tokens: [node], points: state.points };
          else {
            state.points.forEach(p => pointPairs.add(`${p}>${node}`));
            state = { tokens: [node], points: [node] };
          }
        } else {
          const branches = 'v' in node ? node.v : node.b.map(branch => branch.n);
          const after = branches.map(branch => follow(branch, state));
          state = {
            tokens: [...new Set(after.flatMap(a => a.tokens))],
            points: [...new Set(after.flatMap(a => a.points))]
          };
        }
      });
      return state;
    };
    follow(structure.nodes, { tokens: [], points: [] });
    // The tokens of some nodes in the order of the course, once each
    const tokensOf = (nodes: RelayNode[]) => {
      const list: string[] = [];
      const walk = (n: RelayNode[]) =>
        n.forEach(node => {
          if (typeof node === 'string') {
            if (node !== 'x' && !list.includes(node)) list.push(node);
          } else ('v' in node ? node.v : node.b.map(branch => branch.n)).forEach(walk);
        });
      walk(nodes);
      return list;
    };
    const allTokens = tokensOf(structure.nodes);
    const dist: Record<string, number> = {};
    pointPairs.forEach(pair => {
      const [a, b] = pair.split('>');
      const p0 = positionOf(tokenOf(a));
      const p1 = positionOf(tokenOf(b));
      if (p0 && p1) dist[pair] = Math.round((Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * g.m) / 10000) / 10;
    });
    const marked: Record<string, number> = {};
    allTokens
      .filter(key => tokenKind(key) === 'm')
      .forEach(key => (marked[key] = Math.round(markedLength(tokenOf(key)) * 10) / 10));
    // The rows of the control description without what changes
    const rows = new Map<string, DescriptionRow>();
    if (eventName.trim()) rows.set('title', { kind: 'title', text: eventName.trim() });
    rows.set('course', { kind: 'course', name, length: '', climb: climb > 0 ? `${climb} m` : '' });
    rows.set('exchange', { kind: 'exchange' });
    allTokens.forEach(key => {
      const token = tokenOf(key);
      if (token.kind === 's') rows.set(key, { kind: 'start', columns: columnsOf(token) });
      else if (token.kind === 'c')
        rows.set(key, { kind: 'control', number: '', code: codeOf(token), columns: columnsOf(token) });
      else if (token.kind === 'm') rows.set(key, { kind: 'marked', length: marked[key] ?? 0 });
      else if (token.kind === 'f') rows.set(key, { kind: 'finish', length: 0, marked: false });
    });
    const relay: IRelayCourse = {
      ...structure,
      description: drawRelayDescriptionRows(file, rows, warn),
      dist,
      marked
    };
    // The numbers of the controls with all variants (the first one of each fork after the fork before, as in OCAD)
    const allNumbers = new Map<string, Set<number>>();
    const countControls = (nodes: RelayNode[], from: number): number =>
      nodes.reduce((n, node) => {
        if (typeof node === 'string') {
          if (tokenKind(node) !== 'c') return n;
          const code = node.slice(2);
          allNumbers.set(code, (allNumbers.get(code) ?? new Set()).add(n + 1));
          return n + 1;
        }
        const branches = 'v' in node ? node.v : node.b.map(branch => branch.n);
        return Math.max(n, ...branches.map(branch => countControls(branch, n)));
      }, from);
    countControls(structure.nodes, 0);
    // The maps of team 1, the control description of the admin (the one with the most rows) and the length
    const paths = relayTeams(structure, 1)[0]
      .map((code, i) => ({ leg: i + 1, code, parts: relayPath(structure, i + 1, code) }))
      .filter((path): path is { leg: number; code: string; parts: string[][] } => !!path.parts);

    const parts = segments.map((segment, partIndex) => {
      const drawing = new Drawing(file, local, k, warn);
      const draw = (o: IOcdObject, angle?: number, text?: string) => drawObject(file, drawing, o, warn, angle, text);
      drawing.measure = false;
      generic.forEach(o => draw(o));
      drawing.measure = true;
      const tokens = tokensOf(segment);
      tokens.forEach(key => {
        const token = tokenOf(key);
        const objects = courseObjects.get(`${token.kind}:${codeKey(token.code)}`) ?? [];
        if (token.kind === 's') {
          // The start triangle points at the next control, one for each point after it
          const nexts = [...pointPairs]
            .filter(pair => pair.startsWith(`${key}>`))
            .map(pair => pair.slice(key.length + 1))
            .filter(next => tokens.includes(next));
          (nexts.length > 0 ? nexts : ['']).forEach(next => {
            const here = positionOf(token);
            const there = next ? positionOf(tokenOf(next)) : null;
            const angle =
              here && there ? (Math.atan2(there[1] - here[1], there[0] - here[0]) * 180) / Math.PI - 90 : undefined;
            drawing.tag = `${key}>${next}`;
            objects.forEach(o => draw(o, angle));
          });
        } else {
          drawing.tag = key;
          objects.forEach(o => draw(o));
        }
      });
      const legs = [...tokenPairs]
        .map(pair => pair.split('>'))
        .filter(([a, b]) => tokens.includes(a) && tokens.includes(b) && tokenKind(b) !== 'm')
        .map(([a, b]) => ({
          key: `l:${a}>${b}`,
          from: tokenOf(a),
          pieces: [] as IOcdObject[],
          a: endOf(tokenOf(a)),
          b: positionOf(tokenOf(b)),
          gaps: [radiusOf(tokenOf(a)), radiusOf(tokenOf(b))] as [number, number]
        }));
      layout?.legs.forEach((pieces, code) => {
        const candidates = legs.filter(leg => codeKey(leg.from.code) === codeKey(code) && leg.a && leg.b);
        pieces.forEach(piece => {
          if (piece.coords.length === 0) return;
          const first = piece.coords[0];
          const last = piece.coords[piece.coords.length - 1];
          const middle: Point = [(first.x + last.x) / 2, (first.y + last.y) / 2];
          const best = candidates.reduce<{ leg: (typeof legs)[number]; distance: number } | null>((found, leg) => {
            const distance = distanceToSegment(middle, leg.a!, leg.b!);
            return !found || distance < found.distance ? { leg, distance } : found;
          }, null);
          best?.leg.pieces.push(piece);
        });
      });
      legs.forEach(leg => {
        drawing.tag = leg.key;
        if (leg.pieces.length > 0) leg.pieces.forEach(o => draw(o));
        else if (leg.a && leg.b) drawStraightLeg(file, drawing, leg.a, leg.b, ...leg.gaps);
      });
      // The numbers with all variants, the server writes the number of the map
      const numbered = new Set<string>();
      drawing.number = true;
      tokens
        .filter(key => tokenKind(key) === 'c')
        .forEach(key => {
          const code = key.slice(2);
          if (numbered.has(code)) return;
          numbered.add(code);
          const token = tokenOf(key);
          const text = [...(allNumbers.get(code) ?? [])].sort((a, b) => a - b).join('/');
          drawing.tag = `n:${code}`;
          const objects = layout?.numbers.get(token.code) ?? [];
          if (objects.length > 0) draw(objects[0], undefined, text);
          else {
            const here = positionOf(token);
            if (here) drawNumber(file, drawing, here, text);
          }
        });
      drawing.tag = null;
      drawing.number = false;
      layout?.other.forEach(o => draw(o));
      const b = drawing.bounds;
      const descriptions = paths.map(path => relayDescription(relay, path.parts, partIndex, 1, path.leg, path.code));
      return {
        extent: b
          ? ([origin[0] + b[0], origin[1] - b[3], origin[0] + b[2], origin[1] - b[1]] as IOcadCoursePart['extent'])
          : null,
        svg: drawing.svg(),
        description: descriptions.reduce<IOcadDescription | undefined>(
          (most, d) => (!most || d.rows > most.rows ? d : most),
          undefined
        ),
        points: tokens
          .filter(key => tokenKind(key) !== 'm')
          .map(key => positionOf(tokenOf(key)))
          .filter((p): p is Point => !!p)
          .map(p => {
            const [x, y] = local(p[0], p[1]);
            return [Math.round((origin[0] + x) * 10) / 10, Math.round((origin[1] - y) * 10) / 10] as [number, number];
          })
      };
    });
    return {
      name,
      length: Math.round(Math.max(0, ...paths.map(path => relayPathLength(relay, path.parts)))),
      climb,
      controls: Math.max(0, ...paths.map(path => path.parts.flat().filter(t => tokenKind(t) === 'c').length)),
      hasStart: allTokens.some(key => tokenKind(key) === 's'),
      parts: parts.filter(part => part.extent).map(part => ({ ...part, extent: part.extent! })),
      relay
    };
  };

  const courses = courseStrings.map(course => {
    if (course.relay) return relayCourse(course.name, course.climb, course.relay);
    const layout = layouts.get(course.name);
    const pointTokens = (part: IToken[]) => part.filter(token => token.kind !== 'm');
    // The legs of each part: from a point, or the end of a marked route, to the next point (a marked route is drawn
    // instead of the leg to it). The pieces of the course lines of the course setter are given to the nearest leg
    // from the same control, a leg without pieces is a straight line as in OCAD.
    const legs = course.parts.flatMap((part, partIndex) =>
      part
        .slice(1)
        .map((to, index) => ({ partIndex, from: part[index], to, pieces: [] as IOcdObject[] }))
        .filter(leg => leg.to.kind !== 'm')
        .map(leg => ({ ...leg, a: endOf(leg.from), b: positionOf(leg.to) }))
    );
    layout?.legs.forEach((pieces, code) => {
      const candidates = legs.filter(leg => codeKey(leg.from.code) === codeKey(code) && leg.a && leg.b);
      pieces.forEach(piece => {
        if (piece.coords.length === 0) return;
        const first = piece.coords[0];
        const last = piece.coords[piece.coords.length - 1];
        const middle: Point = [(first.x + last.x) / 2, (first.y + last.y) / 2];
        const best = candidates.reduce<{ leg: (typeof legs)[number]; distance: number } | null>((found, leg) => {
          const distance = distanceToSegment(middle, leg.a!, leg.b!);
          return !found || distance < found.distance ? { leg, distance } : found;
        }, null);
        best?.leg.pieces.push(piece);
      });
    });

    // The length along the legs, on the ground
    let length = 0;
    const all = course.parts.flatMap(pointTokens).map(positionOf);
    for (let i = 1; i < all.length; i++) {
      const p0 = all[i - 1];
      const p1 = all[i];
      if (p0 && p1) length += (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * g.m) / 100000;
    }

    // The numbers of the controls go on over the map exchanges
    let number = 0;
    const partNumbers = course.parts.map(part => {
      const numbers = new Map<string, number[]>();
      part.forEach(token => {
        if (token.kind === 'c') {
          number++;
          numbers.set(token.code, [...(numbers.get(token.code) ?? []), number]);
        }
      });
      return numbers;
    });

    // The rows of the control description of each part
    let controlNumber = 0;
    const descriptionRows = course.parts.map((part, partIndex) => {
      const rows: DescriptionRow[] = [];
      if (eventName.trim()) rows.push({ kind: 'title', text: eventName.trim() });
      rows.push({
        kind: 'course',
        name: course.name,
        length: length > 0 ? `${(length / 1000).toFixed(1).replace('.', ',')} km` : '',
        climb: course.climb > 0 ? `${course.climb} m` : ''
      });
      part.forEach((token, index) => {
        if (token.kind === 's') rows.push({ kind: 'start', columns: columnsOf(token) });
        else if (token.kind === 'c') {
          controlNumber++;
          rows.push({ kind: 'control', number: String(controlNumber), code: codeOf(token), columns: columnsOf(token) });
        } else if (token.kind === 'm' && part[index + 1]?.kind !== 'f') {
          rows.push({ kind: 'marked', length: markedLength(token) });
        } else if (token.kind === 'f') {
          const before = part[index - 1];
          const marked = before?.kind === 'm';
          const last = [...part.slice(0, index)].reverse().find(t => t.kind !== 'm');
          const from = last ? positionOf(last) : null;
          const to = positionOf(token);
          const straight = from && to ? (Math.hypot(to[0] - from[0], to[1] - from[1]) * g.m) / 100000 : 0;
          rows.push({ kind: 'finish', marked, length: marked ? markedLength(before) : straight });
        }
      });
      if (partIndex < course.parts.length - 1) rows.push({ kind: 'exchange' });
      return rows;
    });

    const parts = course.parts.map((part, partIndex) => {
      const drawing = new Drawing(file, local, k, warn);
      const draw = (o: IOcdObject, angle?: number, text?: string) => drawObject(file, drawing, o, warn, angle, text);
      // Course symbols on the map, not measured (they can be anywhere)
      drawing.measure = false;
      generic.forEach(o => draw(o));
      drawing.measure = true;
      const points = pointTokens(part);
      part.forEach(token => {
        courseObjects.get(`${token.kind}:${codeKey(token.code)}`)?.forEach(o => {
          // The start triangle points at the next control
          let angle: number | undefined;
          const index = points.indexOf(token);
          const next = index >= 0 ? points[index + 1] : undefined;
          const here = positionOf(token);
          const there = next ? positionOf(next) : null;
          if (token.kind === 's' && here && there) {
            angle = (Math.atan2(there[1] - here[1], there[0] - here[0]) * 180) / Math.PI - 90;
          }
          draw(o, angle);
        });
      });
      legs
        .filter(leg => leg.partIndex === partIndex)
        .forEach(leg => {
          if (leg.pieces.length > 0) leg.pieces.forEach(o => draw(o));
          else if (leg.a && leg.b) drawStraightLeg(file, drawing, leg.a, leg.b, radiusOf(leg.from), radiusOf(leg.to));
        });
      // The control numbers on top of everything
      drawing.number = true;
      partNumbers[partIndex].forEach((controlNumbers, code) => {
        const text = controlNumbers.join('/');
        const objects = layout?.numbers.get(code) ?? [];
        const matching = objects.filter(o => controlNumbers.includes(parseInt(o.text, 10)));
        if (matching.length > 0 && objects.length > 1) matching.forEach(o => draw(o));
        else if (objects.length > 0) draw(objects[0], undefined, text);
        else {
          const here = positionOf({ kind: 'c', code });
          if (here) drawNumber(file, drawing, here, text);
        }
      });
      drawing.number = false;
      layout?.other.forEach(o => draw(o));
      const b = drawing.bounds;
      return {
        extent: b ? [origin[0] + b[0], origin[1] - b[3], origin[0] + b[2], origin[1] - b[1]] : null,
        svg: drawing.svg(),
        description: drawDescription(file, descriptionRows[partIndex], warn),
        points: points
          .map(positionOf)
          .filter((p): p is Point => !!p)
          .map(p => {
            const [x, y] = local(p[0], p[1]);
            return [Math.round((origin[0] + x) * 10) / 10, Math.round((origin[1] - y) * 10) / 10] as [number, number];
          })
      };
    });
    return {
      name: course.name,
      length: Math.round(length),
      climb: course.climb,
      controls: number,
      hasStart: course.parts[0].some(token => token.kind === 's'),
      parts: parts.filter(part => part.extent).map(part => ({ ...part, extent: part.extent! }))
    } as IOcadCourse;
  });
  return {
    scale: g.m,
    origin,
    courses: courses.filter(course => course.parts.length > 0),
    warnings: [...warnings.entries()].map(([text, count]) => `${text} (${count})`)
  };
};
