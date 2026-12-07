import { describe, expect, it } from 'vitest';
import {
  IRelayCourse,
  IRelayStructure,
  parseRelay,
  relayDescription,
  relayMaps,
  relayPath,
  relayPathKeys,
  relayPathLength,
  relayTeams
} from './relay';

/** The values of an OCAD course string ("Men\ts1\tc31..."), without the name */
const values = (text: string): [string, string][] =>
  text
    .split(' ')
    .filter(Boolean)
    .map(part => [part.charAt(0), part.slice(1)]);
const key = (kind: string, code: string) => `${kind}:${code.replace(/^0+(?=.)/, '')}`;
const parse = (text: string, warn: (text: string) => void = () => undefined) => parseRelay(values(text), key, warn)!;

// JWOC 2026 Relay, Men: three legs, five forks (the last one only for the legs 1 and 2, leg 3 runs 63 and 49)
const men = parse(
  'Ys mT2 sS1 r3 v c31 c34 v c32 c37 v c33 c36 q c35 c40 r3 v c41 v c39 v c38 q c42 c61 r3 v c44 c47 v c43 c46 v ' +
    'c59 c48 q c56 c60 mT1 sS2 r3 v c52 v c53 v c54 q c50 c55 l b1-2 r2 v c57 c51 v c58 c62 q b3 c63 c49 p c45 c100 ' +
    'mT4 fM1 L3 R100 F1 T100 C75'
);
// JWOC 2026 Sprint Relay: four legs, the legs 1 and 4 run one part, 2 and 3 another one
const sprint = parse(
  'Ys mT2 sS1 l b1-4 r2 v c38 c32 v c54 c46 q c53 c47 c35 r2 v c49 v c37 q c40 c42 c45 r2 v c33 v c44 q b2-3 r2 v ' +
    'c38 c32 v c54 c46 q c53 c47 c35 r2 v c49 v c37 q c40 c31 c36 r2 v c34 v c56 q c43 c45 r2 v c33 v c44 q p c50 ' +
    'c55 c60 c51 c52 c48 c65 c100 mT1 fM1 L4 E0.90 C34'
);
// Three legs, three forks with three variants each
const three: IRelayStructure = {
  legs: 3,
  nodes: [
    's:S1',
    { v: [['c:1'], ['c:2'], ['c:3']] },
    { v: [['c:4'], ['c:5'], ['c:6']] },
    { v: [['c:7'], ['c:8'], ['c:9']] },
    'f:F1'
  ]
};

const count = <T>(list: T[]) =>
  list.reduce((map, item) => map.set(String(item), (map.get(String(item)) ?? 0) + 1), new Map<string, number>());

describe('parseRelay', () => {
  it('is null for a course without forks', () => {
    expect(parseRelay(values('sS1 c31 c32 fF1'), key, () => undefined)).toBeNull();
  });

  it('reads the forks and the leg variations', () => {
    expect(men.legs).toBe(3);
    expect(men.nodes.slice(0, 3)).toEqual([
      'm:T2',
      's:S1',
      {
        v: [
          ['c:31', 'c:34'],
          ['c:32', 'c:37'],
          ['c:33', 'c:36']
        ]
      }
    ]);
    expect(men.nodes.find(node => typeof node === 'object' && 'b' in node)).toEqual({
      b: [
        {
          l: [1, 2],
          n: [
            {
              v: [
                ['c:57', 'c:51'],
                ['c:58', 'c:62']
              ]
            }
          ]
        },
        { l: [3], n: ['c:63', 'c:49'] }
      ]
    });
    expect(sprint.legs).toBe(4);
  });

  it('leaves out a map exchange in a fork', () => {
    const warnings: string[] = [];
    const course = parse('sS1 r2 v c1 x c2 v c3 q c4 x c5 fF1', text => warnings.push(text));
    expect(warnings).toEqual(['map exchange in a fork']);
    expect(course.nodes).toEqual(['s:S1', { v: [['c:1', 'c:2'], ['c:3']] }, 'c:4', 'x', 'c:5', 'f:F1']);
  });
});

describe('relayPath', () => {
  it('follows the variants of the code and the branch of the leg', () => {
    expect(relayPath(men, 3, 'CBAB')).toEqual([
      [
        'm:T2',
        's:S1',
        'c:33',
        'c:36',
        'c:35',
        'c:40',
        'c:39',
        'c:42',
        'c:61',
        'c:44',
        'c:47',
        'c:56',
        'c:60',
        'm:T1',
        's:S2',
        'c:53',
        'c:50',
        'c:55',
        'c:63',
        'c:49',
        'c:45',
        'c:100',
        'm:T4',
        'f:M1'
      ]
    ]);
    expect(relayPath(men, 1, 'CBABA')![0]).toContain('c:57');
  });

  it('is null for a wrong code or leg', () => {
    expect(relayPath(men, 3, 'CBABA')).toBeNull();
    expect(relayPath(men, 1, 'CBAB')).toBeNull();
    expect(relayPath(men, 1, 'DBABA')).toBeNull();
    expect(relayPath(men, 4, 'AAAA')).toBeNull();
  });

  it('splits the parts at the map exchanges', () => {
    const course = parse('sS1 r2 v c1 v c2 q c3 x c4 fF1');
    expect(relayPath(course, 1, 'B')).toEqual([
      ['s:S1', 'c:2', 'c:3'],
      ['c:4', 'f:F1']
    ]);
  });
});

describe('relayTeams', () => {
  it('lets every team run every variant of each fork over its legs', () => {
    relayTeams(three, 12).forEach(codes => {
      for (let fork = 0; fork < 3; fork++) expect(new Set(codes.map(code => code[fork])).size).toBe(3);
    });
    relayTeams(sprint, 10).forEach(codes => {
      // The legs 1 and 4 have three forks, 2 and 3 four
      expect(codes.map(code => code.length)).toEqual([3, 4, 4, 3]);
      for (let fork = 0; fork < 3; fork++) expect(codes[0][fork]).not.toBe(codes[3][fork]);
      for (let fork = 0; fork < 4; fork++) expect(codes[1][fork]).not.toBe(codes[2][fork]);
    });
    relayTeams(men, 10).forEach(codes => {
      expect(codes.map(code => code.length)).toEqual([5, 5, 4]);
      for (let fork = 0; fork < 4; fork++) expect(new Set(codes.map(code => code[fork])).size).toBe(3);
      expect(codes[0][4]).not.toBe(codes[1][4]);
    });
  });

  it('spreads the variants evenly on each leg, and after each variant of a fork the variants of the next', () => {
    const teams = relayTeams(three, 9);
    for (let leg = 0; leg < 3; leg++) {
      const codes = teams.map(codes => codes[leg]);
      // The first three teams: every variant of each fork once
      for (let fork = 0; fork < 3; fork++) expect(count(codes.slice(0, 3).map(code => code[fork])).size).toBe(3);
      // Nine teams: every pair of variants of two forks once
      for (let first = 0; first < 3; first++)
        for (let second = first + 1; second < 3; second++)
          expect([...count(codes.map(code => code[first] + code[second])).values()]).toEqual(Array(9).fill(1));
    }
  });

  it('is the same for a team every time', () => {
    expect(relayTeams(men, 20).slice(0, 8)).toEqual(relayTeams(structuredClone(men), 8));
    // Every code is a path of its leg
    relayTeams(men, 20).forEach(codes =>
      codes.forEach((code, i) => expect(relayPath(men, i + 1, code)).not.toBeNull())
    );
    relayTeams(sprint, 20).forEach(codes =>
      codes.forEach((code, i) => expect(relayPath(sprint, i + 1, code)).not.toBeNull())
    );
  });

  it('gives the maps of the teams on the legs', () => {
    const codes = relayTeams(men, 10);
    expect(relayMaps(men, 9, 2, [3, 1])).toEqual([
      [9, 1, codes[8][0]],
      [9, 3, codes[8][2]],
      [10, 1, codes[9][0]],
      [10, 3, codes[9][2]]
    ]);
  });
});

describe('relayPathKeys', () => {
  it('tags the start with the next point, the controls, the legs and the numbers of the part', () => {
    const parts = relayPath(parse('mT2 sS1 r2 v c1 v c2 q c3 c1 x c4 fF1'), 1, 'A')!;
    expect(relayPathKeys(parts, 0)).toEqual({
      keep: new Set(['m:T2', 's:S1>c:1', 'l:m:T2>s:S1', 'c:1', 'l:s:S1>c:1', 'c:3', 'l:c:1>c:3', 'l:c:3>c:1']),
      numbers: new Map([
        ['1', [1, 3]],
        ['3', [2]]
      ])
    });
    expect(relayPathKeys(parts, 1).numbers).toEqual(new Map([['4', [4]]]));
  });
});

describe('relayDescription', () => {
  const relay: IRelayCourse = {
    ...parse('mT2 sS1 r2 v c1 v c2 q c3 mT1 fF1 L2'),
    description: {
      rows: {
        title: '<g/>',
        course: '<g/>',
        's:S1': '<g/>',
        'c:1': '<g/>',
        'c:3': '<g/>',
        'f:F1': '<g/>',
        dashes: '<g/>'
      },
      number: [0.6, false],
      length: [0.6, false],
      header: [0.6, true],
      thick: 0.1,
      thin: 0.05
    },
    dist: { 's:S1>c:1': 400, 'c:1>c:3': 600, 'c:3>f:F1': 300 },
    marked: { 'm:T1': 120, 'm:T2': 50 }
  };

  it('has the team and the leg first, then the rows of the part with the numbers and the lengths', () => {
    const parts = relayPath(relay, 2, 'A')!;
    expect(relayPathLength(relay, parts)).toBe(1300);
    const d = relayDescription(relay, parts, 0, 7, 2, 'A');
    // Team, title, course, the marked route to the start, start, 2 controls, finish (with the marked route to it)
    expect(d.rows).toBe(8);
    expect(d.svg).toContain('>Lag 7, Str 2</text>');
    expect(d.svg).toContain('>A</text>');
    expect(d.svg).toContain('>1,3 km</text>');
    expect(d.svg).toContain('>120 m</text>');
    expect(d.svg).toContain('<g transform="translate(0 7)"><g/></g>');
    expect(d.svg.match(/>2<\/text>/g)?.length).toBe(1);
  });
});
