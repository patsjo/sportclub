// Drawing OCAD symbols as SVG: the symbols of the file in paper units (1/100 mm), placed with a function to the
// coordinates of the SVG. Used for the courses on the map and for the control descriptions.
import {
  IOcdColor,
  IOcdElement,
  IOcdFile,
  IOcdObject,
  IOcdPoint,
  IOcdSymbol,
  ocdColorHex,
  SE_AREA,
  SE_CIRCLE,
  SE_DOT,
  SE_LINE,
  ST_AREA,
  ST_LINE,
  ST_LTEXT,
  ST_POINT,
  ST_TEXT,
  X_CTL1,
  X_CTL2,
  Y_HOLE
} from './ocdFile';

export type Point = [number, number];

export const PT = 2540 / 72; // one point in paper units (1/100 mm)

export const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const formatNumber = (value: number, decimals = 2) => {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? '0' : String(rounded);
};

export const isControlPoint = (point: IOcdPoint) => (point.fx & (X_CTL1 | X_CTL2)) !== 0;

/** An OCAD coordinate list split into parts at the hole flags */
export const splitParts = (coords: IOcdPoint[]) => {
  const parts: IOcdPoint[][] = [];
  let current: IOcdPoint[] = [];
  coords.forEach(point => {
    if (point.fy & Y_HOLE && current.length > 0 && !isControlPoint(point)) {
      parts.push(current);
      current = [];
    }
    current.push(point);
  });
  if (current.length > 0) parts.push(current);
  return parts;
};

/** The points of a part as a polyline, the Bezier curves in 8 pieces */
export const flatten = (part: IOcdPoint[]): Point[] => {
  const points: Point[] = [];
  for (let i = 0; i < part.length; i++) {
    const p = part[i];
    if (p.fx & X_CTL1 && i + 2 < part.length && points.length > 0 && part[i + 1].fx & X_CTL2) {
      const [x0, y0] = points[points.length - 1];
      const c1 = part[i];
      const c2 = part[i + 1];
      const end = part[i + 2];
      for (let step = 1; step <= 8; step++) {
        const t = step / 8;
        const mt = 1 - t;
        points.push([
          mt * mt * mt * x0 + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * end.x,
          mt * mt * mt * y0 + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * end.y
        ]);
      }
      i += 2;
    } else {
      points.push([p.x, p.y]);
    }
  }
  return points;
};

export const lineCaps = (style: number): [string, string] => {
  if (style & 2) return ['butt', 'round'];
  switch (style) {
    case 1:
    case 3:
      return ['round', 'round'];
    case 4:
      return ['butt', 'miter'];
    case 6:
      return ['butt', 'round'];
  }
  return ['butt', 'bevel'];
};

export const elementCaps = (flags: number): [string, string] =>
  flags === 1 ? ['round', 'round'] : flags === 4 ? ['butt', 'miter'] : ['butt', 'bevel'];

/**
 * Where a colour of the course is printed (data-o, the IOF order of the colours, see mapExportCourseLayers in
 * mapExport.php): the white for the course overprint, the upper purple over the whole map, the lower purple (and every
 * other colour) under the black, blue and brown of the map. The control numbers are on top of everything ("number").
 */
export type OverprintRole = 'white' | 'upper' | 'lower' | 'number';

export const overprintRole = (color: IOcdColor): OverprintRole => {
  if (ocdColorHex(color) === '#ffffff') return 'white';
  return /övre|ovre|upper/.test(color.name.toLowerCase()) ? 'upper' : 'lower';
};

/** Collects the SVG of a course part for each colour, and the extent of what is measured */
export class Drawing {
  private items = new Map<number, string[]>();
  private numbers = new Map<number, string[]>();
  private defs: string[] = [];
  bounds: [number, number, number, number] | null = null;
  measure = true;
  /** What is drawn now is tagged with this (data-p), so the server can leave it out (a relay course) */
  tag: string | null = null;
  /** What is drawn now is a control number: printed on top of everything (data-o="number") */
  number = false;

  constructor(
    private file: IOcdFile,
    /** Paper (1/100 mm) to the SVG meters */
    private local: (x: number, y: number) => Point,
    /** SVG meters per paper unit */
    private k: number,
    private warn: (text: string) => void
  ) {}

  private extend(x: number, y: number, pad = 0) {
    if (!this.measure) return;
    const b = this.bounds;
    this.bounds = b
      ? [Math.min(b[0], x - pad), Math.min(b[1], y - pad), Math.max(b[2], x + pad), Math.max(b[3], y + pad)]
      : [x - pad, y - pad, x + pad, y + pad];
  }

  private add(color: number, svg: string) {
    if (!this.file.colors.has(color)) {
      this.warn(`colour ${color}`);
      return;
    }
    const items = this.number ? this.numbers : this.items;
    const list = items.get(color) ?? [];
    list.push(this.tag ? `<g data-p="${escapeXml(this.tag)}">${svg}</g>` : svg);
    items.set(color, list);
  }

  private hex(color: number) {
    const c = this.file.colors.get(color);
    return c ? ocdColorHex(c) : '#000000';
  }

  /** SVG path data of the parts (paper points with the Bezier flags) */
  pathData(parts: IOcdPoint[][], closed: boolean, pad = 0) {
    const out: string[] = [];
    const xy = (point: IOcdPoint) => {
      const [x, y] = this.local(point.x, point.y);
      this.extend(x, y, pad);
      return `${formatNumber(x)} ${formatNumber(y)}`;
    };
    parts.forEach(part => {
      if (part.length === 0) return;
      out.push(`M${xy(part[0])}`);
      for (let i = 1; i < part.length; i++) {
        const p = part[i];
        if (p.fx & X_CTL1 && i + 2 < part.length && part[i + 1].fx & X_CTL2 && !isControlPoint(part[i + 2])) {
          out.push(`C${xy(p)} ${xy(part[i + 1])} ${xy(part[i + 2])}`);
          i += 2;
        } else {
          out.push(`L${xy(p)}`);
        }
      }
      if (closed) out.push('Z');
    });
    return out.join('');
  }

  stroke(color: number, width: number, parts: IOcdPoint[][], caps: [string, string], dash?: [number, number]) {
    if (width <= 0) return;
    const d = this.pathData(parts, false, (width * this.k) / 2);
    if (!d) return;
    const [cap, join] = caps;
    this.add(
      color,
      `<path fill="none" stroke="${this.hex(color)}" stroke-width="${formatNumber(width * this.k, 3)}"` +
        (cap !== 'butt' ? ` stroke-linecap="${cap}"` : '') +
        (join !== 'miter' ? ` stroke-linejoin="${join}"` : '') +
        (dash ? ` stroke-dasharray="${formatNumber(dash[0] * this.k, 3)} ${formatNumber(dash[1] * this.k, 3)}"` : '') +
        ` d="${d}"/>`
    );
  }

  fill(color: number, d: string) {
    if (d) this.add(color, `<path fill="${this.hex(color)}" fill-rule="evenodd" d="${d}"/>`);
  }

  circle(color: number, x: number, y: number, radius: number, strokeWidth = 0) {
    if (radius <= 0) return;
    const [cx, cy] = this.local(x, y);
    const r = radius * this.k;
    const w = strokeWidth * this.k;
    this.extend(cx, cy, r + w / 2);
    const center = `cx="${formatNumber(cx)}" cy="${formatNumber(cy)}" r="${formatNumber(r, 3)}"`;
    this.add(
      color,
      strokeWidth > 0
        ? `<circle ${center} fill="none" stroke="${this.hex(color)}" stroke-width="${formatNumber(w, 3)}"/>`
        : `<circle ${center} fill="${this.hex(color)}"/>`
    );
  }

  /** Lines across the area, clipped to it */
  hatch(color: number, area: IOcdPoint[][], d: string, width: number, distance: number, angleDeg: number) {
    const points = area.flat();
    if (points.length < 3 || width <= 0 || distance <= 0) return;
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const radius = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + distance;
    const a = (angleDeg * Math.PI) / 180;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const lines: string[] = [];
    const xy = (x: number, y: number) =>
      this.local(x, y)
        .map(v => formatNumber(v))
        .join(' ');
    for (let t = -Math.ceil(radius / distance) * distance; t <= radius; t += distance) {
      const [px, py] = [cx - dy * t, cy + dx * t];
      lines.push(`M${xy(px - dx * radius, py - dy * radius)}L${xy(px + dx * radius, py + dy * radius)}`);
    }
    const id = `ocadClip${this.defs.length + 1}`;
    this.defs.push(`<clipPath id="${id}"><path d="${d}"/></clipPath>`);
    this.add(
      color,
      `<g clip-path="url(#${id})"><path fill="none" stroke="${this.hex(color)}" stroke-width="${formatNumber(
        width * this.k,
        3
      )}" d="${lines.join('')}"/></g>`
    );
  }

  text(color: number, x: number, y: number, size: number, anchor: string, bold: boolean, text: string) {
    const [tx, ty] = this.local(x, y);
    this.add(
      color,
      `<text x="${formatNumber(tx)}" y="${formatNumber(ty)}" font-family="Arial, Helvetica, sans-serif" font-size="${formatNumber(
        size * this.k,
        3
      )}"${bold ? ' font-weight="bold"' : ''}${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''} fill="${this.hex(
        color
      )}">${escapeXml(text)}</text>`
    );
  }

  /** The extent of a text: its rectangle in paper units */
  measureBox(x0: number, y0: number, x1: number, y1: number) {
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1]
    ].forEach(([x, y]) => this.extend(...this.local(x, y)));
  }

  /**
   * The colours from the bottom of the colour table, each in a group with its role (data-o, overprintRole), covering
   * (the server draws the black, blue and brown of the map over the lower purple), then the control numbers
   */
  svg() {
    const colors = [...this.file.colors.values()].sort((a: IOcdColor, b: IOcdColor) => b.order - a.order);
    const groups = (items: Map<number, string[]>, roleOf: (color: IOcdColor) => OverprintRole) =>
      colors
        .filter(color => items.has(color.number))
        .map(color => {
          const opacity = color.opacity < 0.999 ? ` opacity="${formatNumber(color.opacity, 3)}"` : '';
          return `<g data-o="${roleOf(color)}"${opacity}>${items.get(color.number)!.join('')}</g>`;
        });
    return (
      (this.defs.length > 0 ? `<defs>${this.defs.join('')}</defs>` : '') +
      groups(this.items, overprintRole).join('') +
      groups(this.numbers, () => 'number').join('')
    );
  }
}

/** An object with its symbol, the start rotated as given, the number with the text given */
export const drawObject = (
  file: IOcdFile,
  drawing: Drawing,
  o: IOcdObject,
  warn: (text: string) => void,
  angle?: number,
  text?: string
) => {
  const symbol = file.symbols.get(o.symbol);
  if (!symbol) {
    warn(`symbol ${o.symbol / 1000} missing`);
    return;
  }
  if (o.coords.length === 0) return;
  switch (symbol.type) {
    case ST_POINT:
      placeElements(drawing, symbol.elements, o.coords[0].x, o.coords[0].y, angle ?? o.angle / 10, circleGaps(o));
      break;
    case ST_LINE:
      splitParts(o.coords).forEach(part => drawLine(drawing, symbol, part, warn));
      break;
    case ST_AREA:
      drawArea(file, drawing, symbol, o, warn);
      break;
    case ST_TEXT:
    case ST_LTEXT:
      drawText(drawing, symbol, o, text ?? o.text);
      break;
    default:
      warn(`symbol type ${symbol.type}`);
  }
};

/**
 * The gaps the course setter cut in the circle of a control (OCAD: Cut control circle): each point after the first of a
 * course setting point object is one gap, x and y (with their flags, the low byte) its start and end angle in tenths of
 * a degree, counterclockwise from east (e.g. -19.2° to 1.3°). Empty when there are none.
 */
export const circleGaps = (o: IOcdObject): [number, number][] =>
  o.coords.slice(1).map(p => [(p.x * 256 + p.fx) / 10, (p.y * 256 + p.fy) / 10]);

/** The parts of the circle (degrees counterclockwise from east, from < to) without the gaps */
export const arcsWithoutGaps = (gaps: [number, number][]): [number, number][] => {
  // The gaps in 0-360, a gap over 0° in two
  const cut: [number, number][] = [];
  gaps.forEach(([from, to]) => {
    if (to - from >= 360) cut.push([0, 360]);
    else if (to > from) {
      const start = ((from % 360) + 360) % 360;
      const end = start + (to - from);
      if (end <= 360) cut.push([start, end]);
      else cut.push([start, 360], [0, end - 360]);
    }
  });
  cut.sort((a, b) => a[0] - b[0]);
  const arcs: [number, number][] = [];
  let at = 0;
  cut.forEach(([from, to]) => {
    if (from > at) arcs.push([at, from]);
    at = Math.max(at, to);
  });
  if (at < 360) arcs.push([at, 360]);
  // One arc over 0° when the circle is cut on both sides of it
  if (arcs.length > 1 && arcs[0][0] === 0 && arcs[arcs.length - 1][1] === 360) {
    const last = arcs.pop()!;
    arcs[0] = [last[0] - 360, arcs[0][1]];
  }
  return arcs;
};

export const placeElements = (
  drawing: Drawing,
  elements: IOcdElement[],
  x: number,
  y: number,
  angleDeg: number,
  gaps: [number, number][] = []
) => {
  const a = (angleDeg * Math.PI) / 180;
  const [ca, sa] = [Math.cos(a), Math.sin(a)];
  const at = (p: IOcdPoint): IOcdPoint => ({ ...p, x: x + p.x * ca - p.y * sa, y: y + p.x * sa + p.y * ca });
  elements.forEach(element => {
    if (element.type === SE_CIRCLE && gaps.length > 0) {
      // A cut circle: its arcs, every 2°
      const center = element.coords.length > 0 ? at(element.coords[0]) : { x, y };
      const r = element.diameter / 2;
      const parts = arcsWithoutGaps(gaps).map(([from, to]) => {
        const steps = Math.max(1, Math.ceil((to - from) / 2));
        return Array.from({ length: steps + 1 }, (_, i) => {
          const t = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
          return { x: center.x + r * Math.cos(t), y: center.y + r * Math.sin(t), fx: 0, fy: 0 };
        });
      });
      if (parts.length > 0) drawing.stroke(element.color, element.width, parts, ['butt', 'round']);
    } else if (element.type === SE_DOT || element.type === SE_CIRCLE) {
      const center = element.coords.length > 0 ? at(element.coords[0]) : { x, y };
      if (element.type === SE_DOT) drawing.circle(element.color, center.x, center.y, element.diameter / 2);
      else drawing.circle(element.color, center.x, center.y, element.diameter / 2, element.width);
    } else if (element.type === SE_LINE) {
      drawing.stroke(element.color, element.width, [element.coords.map(at)], elementCaps(element.flags));
    } else if (element.type === SE_AREA) {
      drawing.fill(element.color, drawing.pathData(splitParts(element.coords.map(at)), true));
    }
  });
};

export const drawLine = (drawing: Drawing, symbol: IOcdSymbol, part: IOcdPoint[], warn: (text: string) => void) => {
  const line = symbol.line;
  if (!line || part.length < 2) return;
  if (line.framingWidth > 0) {
    drawing.stroke(line.framingColor, line.framingWidth, [part], lineCaps(line.framingStyle));
  }
  if (line.doubleMode) warn(`double line ${symbol.number / 1000}`);
  if (line.width > 0) {
    const dashed = line.mainLength > 0 && line.mainGap > 0;
    drawing.stroke(
      line.color,
      line.width,
      [part],
      lineCaps(line.style),
      dashed ? [line.mainLength, line.mainGap] : undefined
    );
  }
  const points = flatten(part);
  const angleAt = (i: number) =>
    (Math.atan2(points[i + 1][1] - points[i][1], points[i + 1][0] - points[i][0]) * 180) / Math.PI;
  // Symbols along the line, every main length
  if (line.primary.length > 0 && line.mainLength > 0) {
    const step = line.mainLength + Math.max(0, line.mainGap);
    const count = Math.max(1, line.primaryCount);
    let walked = 0;
    let next = step / 2;
    for (let i = 0; i + 1 < points.length; i++) {
      const segment = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
      while (segment > 0 && next <= walked + segment) {
        const t = (next - walked) / segment;
        const angle = angleAt(i);
        const r = (angle * Math.PI) / 180;
        for (let j = 0; j < count; j++) {
          const offset = (j - (count - 1) / 2) * line.primaryDistance;
          placeElements(
            drawing,
            line.primary,
            points[i][0] + t * (points[i + 1][0] - points[i][0]) + offset * Math.cos(r),
            points[i][1] + t * (points[i + 1][1] - points[i][1]) + offset * Math.sin(r),
            angle
          );
        }
        next += step;
      }
      walked += segment;
    }
  }
  if (line.start.length > 0) placeElements(drawing, line.start, points[0][0], points[0][1], angleAt(0));
  if (line.end.length > 0) {
    const last = points.length - 1;
    placeElements(drawing, line.end, points[last][0], points[last][1], angleAt(last - 1));
  }
};

export const drawArea = (
  file: IOcdFile,
  drawing: Drawing,
  symbol: IOcdSymbol,
  o: IOcdObject,
  warn: (text: string) => void
) => {
  const area = symbol.area;
  if (!area) return;
  const parts = splitParts(o.coords);
  const d = drawing.pathData(parts, true);
  if (area.fillOn) drawing.fill(area.fillColor, d);
  if (area.hatchMode) {
    const angles = area.hatchMode === 2 ? [area.hatchAngle1, area.hatchAngle2] : [area.hatchAngle1];
    angles.forEach(angle =>
      drawing.hatch(area.hatchColor, parts, d, area.hatchWidth, area.hatchDistance, (angle + o.angle) / 10)
    );
  }
  if (area.structureMode && symbol.elements.length > 0) warn(`area structure ${symbol.number / 1000}`);
  if (area.borderOn && area.borderSymbol) {
    const border = file.symbols.get(area.borderSymbol);
    if (border?.type === ST_LINE) parts.forEach(part => drawLine(drawing, border, part, warn));
  }
};

/** A text (the control number) on one line, in the middle of its rectangle when it has one, upright */
export const drawText = (drawing: Drawing, symbol: IOcdSymbol, o: IOcdObject, text: string) => {
  const t = symbol.text;
  const line = text.replace(/\s+/g, ' ').trim();
  if (!t || !line) return;
  const size = (t.size / 10) * PT;
  let x = o.coords[0].x;
  const y = o.coords[0].y;
  let anchor = ['start', 'middle', 'end'][t.alignment & 3] ?? 'start';
  if (o.coords.length >= 5) {
    const box = o.coords.slice(1, 5);
    const xs = box.map(p => p.x);
    const ys = box.map(p => p.y);
    x = (Math.min(...xs) + Math.max(...xs)) / 2;
    anchor = 'middle';
    drawing.measureBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  } else {
    const width = 0.56 * size * line.length;
    const left = anchor === 'middle' ? x - width / 2 : anchor === 'end' ? x - width : x;
    drawing.measureBox(left, y - 0.25 * size, left + width, y + 0.75 * size);
  }
  drawing.text(t.color, x, y, size, anchor, t.weight >= 600, line);
};

/** The number of a control without a place from the course setter: up to the right of the circle */
export const drawNumber = (file: IOcdFile, drawing: Drawing, [x, y]: Point, text: string) => {
  const symbol = [...file.symbols.values()].find(s => Math.floor(s.number / 1000) === 704 && s.text);
  if (!symbol?.text) return;
  const size = (symbol.text.size / 10) * PT;
  const width = 0.56 * size * text.length;
  drawing.measureBox(x + 300, y + 250, x + 300 + width, y + 250 + 0.75 * size);
  drawing.text(symbol.text.color, x + 300, y + 250, size, 'start', false, text);
};

/** A leg as a straight line (the course setter hasn't drawn it), from the edge of the symbol to the edge of the next */
export const drawStraightLeg = (
  file: IOcdFile,
  drawing: Drawing,
  [x0, y0]: Point,
  [x1, y1]: Point,
  gap0: number,
  gap1: number
) => {
  const symbol = [...file.symbols.values()].find(s => Math.floor(s.number / 1000) === 705 && s.line);
  const length = Math.hypot(x1 - x0, y1 - y0);
  if (!symbol?.line || length <= gap0 + gap1) return;
  const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
  const point = (x: number, y: number): IOcdPoint => ({ x, y, fx: 0, fy: 0 });
  drawing.stroke(
    symbol.line.color,
    symbol.line.width,
    [[point(x0 + ux * gap0, y0 + uy * gap0), point(x1 - ux * gap1, y1 - uy * gap1)]],
    lineCaps(symbol.line.style)
  );
};
