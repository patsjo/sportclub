// The coordinate systems of OCAD maps that the courses can be in: Transverse Mercator (SWEREF 99, UTM, ETRS-TM35FIN)
// and Google Mercator. A grid coordinate to Google Mercator (EPSG:3857) meters.

const EARTH_RADIUS = 6378137;

interface ITransverseMercator {
  /** The central meridian (degrees) */
  lon0: number;
  k0: number;
  falseEasting: number;
  falseNorthing: number;
}

// The OCAD code of the coordinate system (string 1039, field i) to EPSG, from ocad_grid_epsg.json of the skill
// ocad_to_svg (only the systems that can be projected here)
const ocadEpsg: Record<number, number> = {
  6005: 3067,
  8006: 25831,
  8007: 25832,
  8008: 25833,
  13002: 3006,
  13003: 3007,
  13004: 3008,
  13005: 3009,
  13006: 3010,
  13007: 3011,
  13008: 3012,
  13009: 3013,
  13010: 3014,
  13011: 3015,
  13012: 3016,
  13013: 3017,
  13014: 3018,
  16007: 25832,
  16008: 25833,
  21003: 25832,
  21004: 25833,
  36001: 25833,
  36002: 25834,
  37001: 25834,
  37002: 25835,
  56000: 3857,
  64000: 3857,
  65000: 3857
};

/** The EPSG code of an OCAD coordinate system, null when it isn't known */
export const ocadGridEpsg = (code: number): number | null => {
  if (ocadEpsg[code]) return ocadEpsg[code];
  const grid = Math.trunc(Math.abs(code) / 1000);
  const zone = Math.abs(code) % 1000;
  if (grid === 2 && zone >= 1 && zone <= 60) return (code < 0 ? 32700 : 32600) + zone; // UTM WGS84
  if (grid === 63 && zone >= 1 && zone <= 60) return 25800 + zone; // UTM ETRS89
  if (grid === 62 && zone >= 1 && zone <= 60) return 26900 + zone; // UTM NAD83
  return null;
};

const utm = (zone: number, south = false): ITransverseMercator => ({
  lon0: -183 + 6 * zone,
  k0: 0.9996,
  falseEasting: 500000,
  falseNorthing: south ? 10000000 : 0
});

// SWEREF 99 12 00 - 23 15 (EPSG:3007-3018), the central meridians
const sweref99Local = [12, 13.5, 15, 16.5, 18, 14.25, 15.75, 17.25, 18.75, 20.25, 21.75, 23.25];

const transverseMercator = (epsg: number): ITransverseMercator | null => {
  if (epsg === 3006) return utm(33);
  if (epsg >= 3007 && epsg <= 3018) {
    return { lon0: sweref99Local[epsg - 3007], k0: 1, falseEasting: 150000, falseNorthing: 0 };
  }
  if (epsg === 3067) return utm(35);
  if (epsg >= 25801 && epsg <= 25860) return utm(epsg - 25800);
  if (epsg >= 26901 && epsg <= 26960) return utm(epsg - 26900);
  if (epsg >= 32601 && epsg <= 32660) return utm(epsg - 32600);
  if (epsg >= 32701 && epsg <= 32760) return utm(epsg - 32700, true);
  return null;
};

// GRS 80 (WGS 84 is the same within a millimetre here): the inverse of the Gauss-Krüger projection (the formulas of
// Lantmäteriet, "Gauss conformal projection (Transverse Mercator), Krüger's formulas")
const f = 1 / 298.257222101;
const e2 = f * (2 - f);
const n = f / (2 - f);
const aRoof = (6378137 / (1 + n)) * (1 + (n * n) / 4 + (n * n * n * n) / 64);
const delta = [
  n / 2 - (2 * n * n) / 3 + (37 * n ** 3) / 96 - n ** 4 / 360,
  (n * n) / 48 + n ** 3 / 15 - (437 * n ** 4) / 1440,
  (17 * n ** 3) / 480 - (37 * n ** 4) / 840,
  (4397 * n ** 4) / 161280
];
const aStar = e2 + e2 ** 2 + e2 ** 3 + e2 ** 4;
const bStar = -(7 * e2 ** 2 + 17 * e2 ** 3 + 30 * e2 ** 4) / 6;
const cStar = (224 * e2 ** 3 + 889 * e2 ** 4) / 120;
const dStar = -(4279 * e2 ** 4) / 1260;

/** Grid (easting, northing) to [lng, lat] (degrees) */
const inverseTransverseMercator = (tm: ITransverseMercator, easting: number, northing: number): [number, number] => {
  const xi = (northing - tm.falseNorthing) / (tm.k0 * aRoof);
  const eta = (easting - tm.falseEasting) / (tm.k0 * aRoof);
  let xiPrime = xi;
  let etaPrime = eta;
  delta.forEach((d, index) => {
    const k = 2 * (index + 1);
    xiPrime -= d * Math.sin(k * xi) * Math.cosh(k * eta);
    etaPrime -= d * Math.cos(k * xi) * Math.sinh(k * eta);
  });
  const phiStar = Math.asin(Math.sin(xiPrime) / Math.cosh(etaPrime));
  const deltaLambda = Math.atan(Math.sinh(etaPrime) / Math.cos(xiPrime));
  const s = Math.sin(phiStar) ** 2;
  const phi = phiStar + Math.sin(phiStar) * Math.cos(phiStar) * (aStar + bStar * s + cStar * s * s + dStar * s * s * s);
  return [tm.lon0 + (deltaLambda * 180) / Math.PI, (phi * 180) / Math.PI];
};

/** The projection of the grid of the OCAD code to Google Mercator meters, throws when the system isn't supported */
export const gridToMercator = (code: number): ((easting: number, northing: number) => [number, number]) => {
  const epsg = ocadGridEpsg(code);
  if (epsg === 3857) return (easting, northing) => [easting, northing];
  const tm = epsg ? transverseMercator(epsg) : null;
  if (!tm) throw new Error(`OCAD coordinate system ${code}${epsg ? ` (EPSG:${epsg})` : ''}`);
  return (easting, northing) => {
    const [lng, lat] = inverseTransverseMercator(tm, easting, northing);
    return [
      (EARTH_RADIUS * lng * Math.PI) / 180,
      EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
    ];
  };
};
