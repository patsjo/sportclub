// Relay courses of OCAD: a course with forks (the variants A, B, C... of a part of the course, "r3 v ... v ... q" in the
// course string) and leg variations (parts that only some legs run, "l b1-4 ... b2-3 ... p", the legs 1 and 4, then 2
// and 3). Every team runs every variant of a fork over its legs, and the variants are spread as evenly as possible: for
// each leg every variant of a fork as often, and those who had A at a fork get A, B and C as often at the next one.
// A map is the course of one team on one leg ("Lag 2, Str 3", the variant code "ABC", one letter for each fork on the
// way of the leg). The server draws it from the same course as the admin sees (all variants, each control, leg and
// number tagged) and puts its control description together row by row, as relayDescription does here.

/** "c:38" a control (s start, f finish, m marked route), "x" a map exchange, a fork, or the parts some legs run */
export type RelayNode = string | { v: RelayNode[][] } | { b: { l: number[]; n: RelayNode[] }[] };

export interface IRelayStructure {
  /** The number of legs, 1 for a course with forks that isn't a relay */
  legs: number;
  nodes: RelayNode[];
}

/** What the server needs to put the control description of a map together */
export interface IRelayDescription {
  /**
   * What doesn't change in a row, in row 0 (from (0, 0) to (8, 1), in boxes): 'title', 'course' (the name and the
   * climb), 'exchange', 'dashes' (a marked route to the finish) and for each start, control, marked route and finish its
   * row by its key ('s:S1', 'c:38' without the number, 'm:T1' with its length, 'f:M1' without the length)
   */
  rows: Record<string, string>;
  /** The size (boxes) and bold of the number, the lengths and the header */
  number: [number, boolean];
  length: [number, boolean];
  header: [number, boolean];
  /** The widths (boxes) of the thick and the thin lines */
  thick: number;
  thin: number;
}

export interface IRelayCourse extends IRelayStructure {
  description: IRelayDescription;
  /** Meters on the ground between two points that follow each other, "c:38>c:32" */
  dist: Record<string, number>;
  /** Meters of each marked route, "m:T1" */
  marked: Record<string, number>;
}

/** One map of a relay: the team, the leg (1-) and the variant code */
export type RelayMap = [number, number, string];

const isFork = (node: RelayNode): node is { v: RelayNode[][] } => typeof node === 'object' && 'v' in node;
const isLegs = (node: RelayNode): node is { b: { l: number[]; n: RelayNode[] }[] } =>
  typeof node === 'object' && 'b' in node;

/** The kind of a token, "c" for "c:38" */
export const tokenKind = (token: string) => token.charAt(0);

/**
 * The structure of the course from the values of its course string, null when it has no forks or leg variations.
 * tokenKey gives the key of a start, control, finish or marked route ("c:38"). A map exchange inside a fork is left
 * out (warned).
 */
export const parseRelay = (
  values: [string, string][],
  tokenKey: (kind: string, code: string) => string,
  warn: (text: string) => void
): IRelayStructure | null => {
  if (!values.some(([key]) => key === 'r' || key === 'l')) return null;
  type Frame =
    | { kind: 'root'; nodes: RelayNode[] }
    | { kind: 'fork'; variants: RelayNode[][] }
    | { kind: 'legs'; branches: { l: number[]; n: RelayNode[] }[] };
  const root: Frame = { kind: 'root', nodes: [] };
  const stack: Frame[] = [root];
  let legs = 1;
  const current = (): RelayNode[] => {
    const top = stack[stack.length - 1];
    if (top.kind === 'root') return top.nodes;
    if (top.kind === 'fork') {
      if (top.variants.length === 0) top.variants.push([]);
      return top.variants[top.variants.length - 1];
    }
    if (top.branches.length === 0) top.branches.push({ l: [], n: [] });
    return top.branches[top.branches.length - 1].n;
  };
  const close = () => {
    const top = stack.pop()!;
    if (top.kind === 'fork') current().push({ v: top.variants });
    else if (top.kind === 'legs') current().push({ b: top.branches.filter(branch => branch.l.length > 0) });
  };
  values.forEach(([key, value]) => {
    const top = stack[stack.length - 1];
    if (key === 's' || key === 'c' || key === 'f' || key === 'm') current().push(tokenKey(key, value));
    else if (key === 'x') {
      if (stack.length === 1) current().push('x');
      else warn('map exchange in a fork');
    } else if (key === 'r') stack.push({ kind: 'fork', variants: [] });
    else if (key === 'v' && top.kind === 'fork') top.variants.push([]);
    else if (key === 'q' && top.kind === 'fork') close();
    else if (key === 'l') stack.push({ kind: 'legs', branches: [] });
    else if (key === 'b' && top.kind === 'legs') {
      const branchLegs = [
        ...new Set(
          value
            .split(/[-,]/)
            .map(text => parseInt(text, 10))
            .filter(leg => leg >= 1 && leg <= 20)
        )
      ];
      top.branches.push({ l: branchLegs, n: [] });
      legs = Math.max(legs, ...branchLegs);
    } else if (key === 'p' && top.kind === 'legs') close();
    else if (key === 'L') legs = Math.max(legs, Math.min(20, parseInt(value, 10) || 1));
  });
  while (stack.length > 1) close();
  return { legs, nodes: root.nodes };
};

/** The tokens of the parts (split at the map exchanges) of the leg with the variant code, null when it doesn't fit */
export const relayPath = (structure: IRelayStructure, leg: number, code: string): string[][] | null => {
  const parts: string[][] = [[]];
  let position = 0;
  let ok = true;
  const walk = (nodes: RelayNode[]) => {
    for (const node of nodes) {
      if (!ok) return;
      if (typeof node === 'string') {
        if (node === 'x') parts.push([]);
        else parts[parts.length - 1].push(node);
      } else if (isFork(node)) {
        const index = code.charCodeAt(position) - 65;
        position++;
        if (!(index >= 0 && index < node.v.length)) {
          ok = false;
          return;
        }
        walk(node.v[index]);
      } else {
        const branch = node.b.find(b => b.l.includes(leg));
        if (branch) walk(branch.n);
      }
    }
  };
  walk(structure.nodes);
  return ok && position === code.length && leg >= 1 && leg <= structure.legs ? parts : null;
};

/** Every fork in the order of the course, its number */
const forkIds = (nodes: RelayNode[]) => {
  const ids = new Map<RelayNode, number>();
  const walk = (list: RelayNode[]) =>
    list.forEach(node => {
      if (isFork(node)) {
        ids.set(node, ids.size);
        node.v.forEach(walk);
      } else if (isLegs(node)) node.b.forEach(branch => walk(branch.n));
    });
  walk(nodes);
  return ids;
};

/** The number of forks of the course */
export const relayForkCount = (structure: IRelayStructure) => forkIds(structure.nodes).size;

/**
 * The ways the legs (count) can run the variants of a fork: each leg another variant (more variants than legs), else
 * every variant by some leg, the first leg first. Only shifted when there are too many.
 */
const forkCandidates = (count: number, variants: number) => {
  const total = variants ** count;
  if (total > 50000)
    return Array.from({ length: variants }, (_, shift) =>
      Array.from({ length: count }, (_, i) => (i + shift) % variants)
    );
  const list: number[][] = [];
  for (let x = 0; x < total; x++) {
    const candidate: number[] = [];
    let rest = x;
    for (let i = count - 1; i >= 0; i--) {
      candidate[i] = rest % variants;
      rest = Math.floor(rest / variants);
    }
    const used = new Set(candidate).size;
    if (count <= variants ? used === count : used === variants) list.push(candidate);
  }
  return list;
};

// The teams counted of each course (the most of them)
const countedTeams = new WeakMap<IRelayStructure, string[][]>();
// The same variant again on a leg costs more than a pair of variants seen before
const SAME_VARIANT_COST = 1000;
// At most this many ways of a team are tried (the best one found, the first one is fork after fork)
const MAX_TRIED = 20000;

/**
 * The variant codes of the teams 1-count, for each leg ("ABC", a letter for each fork on the way of the leg), the same
 * for a team every time. Team after team, the way of the team that costs the least: on each leg each variant of a fork
 * as often as possible, then each pair of variants of two forks (A at the first fork, then A, B and C as often at the
 * next). All ways are tried (with the cheapest first, so the first one is fork after fork), at most MAX_TRIED.
 */
export const relayTeams = (structure: IRelayStructure, count: number): string[][] => {
  // The same course again (another number of teams): the teams counted before
  const counted = countedTeams.get(structure);
  if (counted && counted.length >= count) return counted.slice(0, count);
  const ids = forkIds(structure.nodes);
  const used = new Map<string, number>();
  const together = new Map<string, number>();
  const get = (map: Map<string, number>, key: string) => map.get(key) ?? 0;
  const add = (map: Map<string, number>, key: string) => map.set(key, get(map, key) + 1);
  const candidates = new Map<string, number[][]>();
  const candidatesOf = (legCount: number, variants: number) => {
    const key = `${legCount}|${variants}`;
    if (!candidates.has(key)) candidates.set(key, forkCandidates(legCount, variants));
    return candidates.get(key)!;
  };
  const allLegs = Array.from({ length: structure.legs }, (_, i) => i + 1);
  type Task = { nodes: RelayNode[]; legs: number[] };
  // A choice: the leg runs the variant of the fork
  type Choice = [number, number, number];
  const teams: string[][] = [];
  for (let team = 0; team < count; team++) {
    // The forks chosen on each leg of the team so far
    const chosen = allLegs.map(() => [] as [number, number][]);
    const plan: Choice[] = [];
    let best = null as Choice[] | null;
    let bestCost = Infinity;
    let tried = 0;
    const search = (queue: Task[], cost: number) => {
      if (cost >= bestCost || tried >= MAX_TRIED) return;
      // The next fork in the order of the course
      const rest = [...queue];
      while (rest.length > 0) {
        const task = rest.shift()!;
        const index = task.nodes.findIndex(node => typeof node !== 'string');
        if (index < 0 || task.legs.length === 0) continue;
        const node = task.nodes[index];
        const after: Task = { nodes: task.nodes.slice(index + 1), legs: task.legs };
        if (isLegs(node)) {
          search(
            [
              ...node.b.map(branch => ({ nodes: branch.n, legs: task.legs.filter(leg => branch.l.includes(leg)) })),
              after,
              ...rest
            ],
            cost
          );
          return;
        }
        const fork = node as { v: RelayNode[][] };
        if (fork.v.length === 0) {
          search([after, ...rest], cost);
          return;
        }
        const id = ids.get(node)!;
        const costOf = (candidate: number[]) =>
          task.legs.reduce(
            (sum, leg, i) =>
              sum +
              SAME_VARIANT_COST * get(used, `${leg}|${id}|${candidate[i]}`) +
              chosen[leg - 1].reduce(
                (pairs, [other, variant]) => pairs + get(together, `${leg}|${other}|${variant}|${id}|${candidate[i]}`),
                0
              ),
            0
          );
        const ordered = candidatesOf(task.legs.length, fork.v.length)
          .map(candidate => ({ candidate, cost: costOf(candidate) }))
          .sort((a, b) => a.cost - b.cost);
        for (const { candidate, cost: more } of ordered) {
          task.legs.forEach((leg, i) => {
            plan.push([leg, id, candidate[i]]);
            chosen[leg - 1].push([id, candidate[i]]);
          });
          search(
            [
              ...fork.v.map((variant, v) => ({ nodes: variant, legs: task.legs.filter((_, i) => candidate[i] === v) })),
              after,
              ...rest
            ],
            cost + more
          );
          task.legs.forEach(leg => {
            plan.pop();
            chosen[leg - 1].pop();
          });
        }
        return;
      }
      // Every fork is chosen
      tried++;
      if (cost < bestCost) {
        bestCost = cost;
        best = [...plan];
      }
    };
    search([{ nodes: structure.nodes, legs: allLegs }], 0);
    // The way of the team is counted, the code of each leg in the order of its forks
    const codes = allLegs.map(() => '');
    const seen = allLegs.map(() => [] as [number, number][]);
    (best ?? []).forEach(([leg, fork, variant]) => {
      add(used, `${leg}|${fork}|${variant}`);
      seen[leg - 1].forEach(([other, v]) => add(together, `${leg}|${other}|${v}|${fork}|${variant}`));
      seen[leg - 1].push([fork, variant]);
      codes[leg - 1] += String.fromCharCode(65 + variant);
    });
    teams.push(codes);
  }
  countedTeams.set(structure, teams);
  return teams;
};

/** The maps of the teams from the first one (1-) on the legs, team after team */
export const relayMaps = (structure: IRelayStructure, firstTeam: number, teams: number, legs: number[]) => {
  const codes = relayTeams(structure, firstTeam + teams - 1);
  const maps: RelayMap[] = [];
  for (let team = firstTeam; team < firstTeam + teams; team++)
    [...legs].sort((a, b) => a - b).forEach(leg => maps.push([team, leg, codes[team - 1][leg - 1]]));
  return maps;
};

/**
 * What of the course is drawn on a part of a map (the tags of the course SVG): each start with the point after it
 * ("s:S1>c:38"), control, finish and marked route, each leg ("l:c:38>c:32"), and the numbers of each control of the
 * part ("38" => [5], "59" => [3, 9] when it is visited twice), numbered from the start over the map exchanges.
 */
export const relayPathKeys = (parts: string[][], partIndex: number) => {
  const keep = new Set<string>();
  const numbers = new Map<string, number[]>();
  let number = parts.slice(0, partIndex).reduce((sum, p) => sum + p.filter(t => tokenKind(t) === 'c').length, 0);
  const part = parts[partIndex] ?? [];
  const points = part.filter(token => tokenKind(token) !== 'm');
  part.forEach((token, index) => {
    if (tokenKind(token) === 's') {
      const next = points[points.indexOf(token) + 1];
      keep.add(`${token}>${next ?? ''}`);
    } else keep.add(token);
    if (index > 0 && tokenKind(token) !== 'm') keep.add(`l:${part[index - 1]}>${token}`);
    if (tokenKind(token) === 'c') {
      number++;
      const code = token.slice(2);
      numbers.set(code, [...(numbers.get(code) ?? []), number]);
    }
  });
  return { keep, numbers };
};

/** Meters on the ground along the points of the parts (straight from point to point, also over a map exchange) */
export const relayPathLength = (relay: IRelayCourse, parts: string[][]) => {
  const points = parts.flat().filter(token => tokenKind(token) !== 'm');
  let length = 0;
  for (let i = 1; i < points.length; i++) length += relay.dist[`${points[i - 1]}>${points[i]}`] ?? 0;
  return length;
};

const svgNumber = (value: number, decimals = 3) => {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? '0' : String(rounded);
};
const xmlText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const COLUMNS = 8;

/** "Lag 2, Str 3" */
export const relayMapName = (team: number, leg: number) => `Lag ${team}, Str ${leg}`;

/**
 * The control description of a part of a map of the relay course: the team and the leg (larger) and the variant code
 * (smaller) first, then the rows of the part as drawDescription draws them. As mapExportRelayDescription on the server.
 */
export const relayDescription = (
  relay: IRelayCourse,
  parts: string[][],
  partIndex: number,
  team: number,
  leg: number,
  code: string
) => {
  const d = relay.description;
  const out: string[] = [];
  const horizontal: [number, boolean][] = [];
  let index = 0;
  const row = (key: string) => {
    if (d.rows[key]) out.push(`<g transform="translate(0 ${index})">${d.rows[key]}</g>`);
  };
  const text = (style: [number, boolean], value: string, x: number, anchor = 'middle', maxWidth = Infinity) => {
    if (!value) return;
    let size = style[0];
    const width = 0.55 * size * value.length;
    if (width > maxWidth) size *= maxWidth / width;
    out.push(
      `<text x="${svgNumber(x, 2)}" y="${svgNumber(index + 0.5 + 0.36 * size, 2)}" font-family="Arial, Helvetica, sans-serif"` +
        ` font-size="${svgNumber(size)}"${style[1] ? ' font-weight="bold"' : ''}` +
        `${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''} fill="#000000">${xmlText(value)}</text>`
    );
  };
  const meters = (length: number) => `${Math.round(length / 10) * 10} m`;
  // The team and the leg larger, the variant smaller
  text([d.header[0] * 1.15, true], relayMapName(team, leg), (COLUMNS - 2) / 2, 'middle', COLUMNS - 2.4);
  text([d.length[0] * 0.75, false], code, COLUMNS - 1, 'middle', 1.8);
  horizontal.push([++index, false]);
  if (d.rows.title) {
    row('title');
    horizontal.push([++index, false]);
  }
  const length = relayPathLength(relay, parts);
  row('course');
  text(d.length, length > 0 ? `${(length / 1000).toFixed(1).replace('.', ',')} km` : '', 4.5, 'middle', 2.8);
  horizontal.push([++index, true]);
  let controlNumber = parts.slice(0, partIndex).reduce((sum, p) => sum + p.filter(t => tokenKind(t) === 'c').length, 0);
  let controlsInGroup = 0;
  const part = parts[partIndex] ?? [];
  part.forEach((token, i) => {
    const kind = tokenKind(token);
    if (kind === 's' || kind === 'c') {
      row(token);
      if (kind === 'c') {
        controlNumber++;
        controlsInGroup++;
        text(d.number, String(controlNumber), 0.5, 'middle', 0.9);
      }
      horizontal.push([++index, kind === 'c' && controlsInGroup % 3 === 0]);
    } else if (kind === 'm' && tokenKind(part[i + 1] ?? '') !== 'f') {
      row(token);
      horizontal.push([++index, false]);
    } else if (kind === 'f') {
      const before = part[i - 1];
      const marked = !!before && tokenKind(before) === 'm';
      const last = [...part.slice(0, i)].reverse().find(t => tokenKind(t) !== 'm');
      row(token);
      if (marked) row('dashes');
      text(
        d.length,
        meters(marked ? (relay.marked[before] ?? 0) : last ? (relay.dist[`${last}>${token}`] ?? 0) : 0),
        COLUMNS / 2
      );
      horizontal.push([++index, false]);
    }
  });
  if (partIndex < parts.length - 1) {
    row('exchange');
    horizontal.push([++index, false]);
  }
  const line = (width: number, x0: number, y0: number, x1: number, y1: number) =>
    out.push(
      `<path fill="none" stroke="#000000" stroke-width="${svgNumber(width)}" d="M${svgNumber(x0, 2)} ${svgNumber(
        y0,
        2
      )}L${svgNumber(x1, 2)} ${svgNumber(y1, 2)}"/>`
    );
  horizontal.slice(0, -1).forEach(([y, isThick]) => line(isThick ? d.thick : d.thin, 0, y, COLUMNS, y));
  const half = d.thick / 2;
  line(d.thick, -half, 0, COLUMNS + half, 0);
  line(d.thick, -half, index, COLUMNS + half, index);
  line(d.thick, 0, 0, 0, index);
  line(d.thick, COLUMNS, 0, COLUMNS, index);
  return {
    svg: `<path fill="#ffffff" d="M0 0H${COLUMNS}V${index}H0Z"/><g style="mix-blend-mode:multiply">${out.join('')}</g>`,
    rows: index
  };
};
