// Reader for OCAD files (.ocd) version 12 and OCAD 2018 and later: the strings, colours, symbols and objects that the
// course setting needs. A port of the reader of the skill ocad_to_svg (.claude/skills/ocad_to_svg/ocd_reader.py).
// Coordinates and symbol lengths are 1/100 mm on the paper, the y axis up.

// The flags of a coordinate
export const X_CTL1 = 0x01; // the first Bezier control point
export const X_CTL2 = 0x02; // the second Bezier control point
export const X_AREA = 0x08; // area border: the line is not drawn from this point to the next
export const Y_HOLE = 0x02; // the first point of a hole or a new part

// Object types
export const OT_POINT = 1;
export const OT_LINE = 2;
export const OT_AREA = 3;

// Symbol types
export const ST_POINT = 1;
export const ST_LINE = 2;
export const ST_AREA = 3;
export const ST_TEXT = 4;
export const ST_LTEXT = 6;

// The element types of a point symbol
export const SE_LINE = 1;
export const SE_AREA = 2;
export const SE_CIRCLE = 3;
export const SE_DOT = 4;

export interface IOcdPoint {
  x: number;
  y: number;
  fx: number;
  fy: number;
}

/** One element of a point symbol (line, area, circle or dot) */
export interface IOcdElement {
  type: number;
  flags: number;
  color: number;
  width: number;
  diameter: number;
  coords: IOcdPoint[];
}

export interface IOcdLineSymbol {
  color: number;
  width: number;
  style: number;
  mainLength: number;
  mainGap: number;
  endLength: number;
  doubleMode: number;
  framingColor: number;
  framingWidth: number;
  framingStyle: number;
  primary: IOcdElement[];
  primaryCount: number;
  primaryDistance: number;
  corner: IOcdElement[];
  start: IOcdElement[];
  end: IOcdElement[];
}

export interface IOcdAreaSymbol {
  borderSymbol: number;
  borderOn: boolean;
  fillOn: boolean;
  fillColor: number;
  hatchMode: number;
  hatchColor: number;
  hatchWidth: number;
  hatchDistance: number;
  hatchAngle1: number;
  hatchAngle2: number;
  structureMode: number;
}

export interface IOcdTextSymbol {
  font: string;
  color: number;
  /** 1/10 pt */
  size: number;
  weight: number;
  italic: boolean;
  alignment: number;
}

export interface IOcdSymbol {
  number: number;
  type: number;
  status: number;
  name: string;
  /** The point symbol, or the structure of an area symbol */
  elements: IOcdElement[];
  line?: IOcdLineSymbol;
  area?: IOcdAreaSymbol;
  text?: IOcdTextSymbol;
}

export interface IOcdObject {
  symbol: number;
  type: number;
  /** 1/10 degree */
  angle: number;
  coords: IOcdPoint[];
  text: string;
  /** The course setting: e.g. "1031\tYc" (a control) or "Men\tf31" (the leg from 31 of the course Men) */
  courseString: string;
  /** 1 normal, 2 hidden, 0 and 3 deleted */
  status: number;
  /** 0 a normal object, 1 a course setting object, 2 a layout object of a course */
  viewType: number;
}

export interface IOcdColor {
  number: number;
  name: string;
  /** 0-100 */
  cmyk: [number, number, number, number];
  opacity: number;
  /** The place in the colour table, 0 is on top */
  order: number;
}

export interface IOcdGeoreference {
  /** The scale of the map */
  m: number;
  /** The grid coordinate of the paper origin */
  x: number;
  y: number;
  /** The angle (degrees) from the grid north to the paper up */
  a: number;
  /** The OCAD code of the coordinate system */
  i: number;
  /** Real world coordinates on */
  r: number;
}

export interface IOcdFile {
  version: number;
  strings: { type: number; text: string }[];
  colors: Map<number, IOcdColor>;
  symbols: Map<number, IOcdSymbol>;
  objects: IOcdObject[];
  georeference: IOcdGeoreference;
}

const utf16Decoder = new TextDecoder('utf-16le');
const utf8Decoder = new TextDecoder('utf-8');

/** A tab separated parameter string 'first\tkval\tkval' as the first and the [key, value] pairs */
export const parseParameterString = (text: string): [string, [string, string][]] => {
  const parts = text.split('\t');
  return [
    parts[0],
    parts
      .slice(1)
      .filter(part => part)
      .map(part => [part[0], part.slice(1)] as [string, string])
  ];
};

export const readOcdFile = (buffer: ArrayBuffer): IOcdFile => {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  if (buffer.byteLength < 48 || view.getInt16(0, true) !== 0x0cad) throw new Error('Not an OCAD file');
  const version = view.getInt16(4, true);
  if (version < 12) throw new Error(`OCAD ${version} file, save it with OCAD 12 or later`);
  const inside = (position: number, length: number) => position > 0 && position + length <= buffer.byteLength;
  const u8 = (position: number) => view.getUint8(position);
  const u16 = (position: number) => view.getUint16(position, true);
  const i16 = (position: number) => view.getInt16(position, true);
  const u32 = (position: number) => view.getUint32(position, true);
  const i32 = (position: number) => view.getInt32(position, true);
  const utf16 = (position: number, chars: number) => {
    const end = Math.min(buffer.byteLength, position + 2 * chars);
    return utf16Decoder.decode(bytes.subarray(position, end - ((end - position) % 2))).split('\0')[0];
  };
  const pascal = (position: number, maxLength: number) =>
    utf8Decoder.decode(bytes.subarray(position + 1, position + 1 + Math.min(u8(position), maxLength)));

  const coords = (position: number, count: number): IOcdPoint[] => {
    const points: IOcdPoint[] = [];
    for (let i = 0; i < count && inside(position + 8 * i, 8); i++) {
      const x = i32(position + 8 * i);
      const y = i32(position + 8 * i + 4);
      points.push({ x: x >> 8, y: y >> 8, fx: x & 0xff, fy: y & 0xff });
    }
    return points;
  };

  // Point symbol elements, the size in 8 byte blocks
  const elements = (position: number, size: number): IOcdElement[] => {
    const result: IOcdElement[] = [];
    const end = position + size * 8;
    let p = position;
    while (p + 16 <= end && inside(p, 16)) {
      const count = u16(p + 10);
      result.push({
        type: u16(p),
        flags: u16(p + 2),
        color: u16(p + 4),
        width: i16(p + 6),
        diameter: i16(p + 8),
        coords: coords(p + 16, count)
      });
      p += 16 + 8 * count;
    }
    return result;
  };

  // The blocks of an index, each with the position of the next block first
  const blocks = (first: number, size: number) => {
    const result: number[] = [];
    const seen = new Set<number>();
    for (let block = first; block && !seen.has(block) && inside(block, size); block = u32(block)) {
      seen.add(block);
      result.push(block);
    }
    return result;
  };

  // Strings
  const strings: { type: number; text: string }[] = [];
  blocks(u32(32), 4 + 256 * 16).forEach(block => {
    for (let i = 0; i < 256; i++) {
      const entry = block + 4 + 16 * i;
      const position = i32(entry);
      const length = i32(entry + 4);
      const type = i32(entry + 8);
      if (position <= 0 || length <= 0 || type === 0 || !inside(position, length)) continue;
      strings.push({ type, text: utf8Decoder.decode(bytes.subarray(position, position + length)).split('\0')[0] });
    }
  });
  const stringsOf = (type: number) => strings.filter(s => s.type === type).map(s => s.text);

  // Colours, in the order of the colour table (the first is on top)
  const colors = new Map<number, IOcdColor>();
  stringsOf(9).forEach((text, order) => {
    const [name, values] = parseParameterString(text);
    const value = (key: string) => values.find(([k]) => k === key)?.[1];
    const number = parseInt(value('n') ?? '', 10);
    if (isNaN(number)) return;
    const percent = (key: string) => parseFloat(value(key) ?? '0') || 0;
    const opacity = parseFloat(value('t') ?? '100');
    colors.set(number, {
      number,
      name,
      cmyk: [percent('c'), percent('m'), percent('y'), percent('k')],
      opacity: isNaN(opacity) ? 1 : opacity / 100,
      order
    });
  });

  // Symbols
  const symbols = new Map<number, IOcdSymbol>();
  blocks(u32(8), 4 + 256 * 4).forEach(block => {
    for (let i = 0; i < 256; i++) {
      const position = u32(block + 4 + 4 * i);
      if (!position || !inside(position, 800)) continue;
      const symbol: IOcdSymbol = {
        number: u32(position + 4),
        type: u8(position + 8),
        status: u8(position + 11),
        name: utf16(position + 56, 64),
        elements: []
      };
      const p = position + 796;
      if (symbol.type === ST_POINT) {
        symbol.elements = elements(p + 4, u16(p));
      } else if (symbol.type === ST_LINE && inside(p, 76)) {
        const sizes = [0, 1, 2, 3, 4].map(index => u16(p + 64 + 2 * index));
        let q = p + 76;
        const parts = sizes.map(size => {
          const part = elements(q, size);
          q += size * 8;
          return part;
        });
        symbol.line = {
          color: u16(p),
          width: i16(p + 2),
          style: u16(p + 4),
          mainLength: i16(p + 10),
          endLength: i16(p + 12),
          mainGap: i16(p + 14),
          primaryCount: i16(p + 22),
          primaryDistance: i16(p + 24),
          doubleMode: u16(p + 26),
          framingColor: u16(p + 58),
          framingWidth: i16(p + 60),
          framingStyle: u16(p + 62),
          primary: parts[0],
          corner: parts[2],
          start: parts[3],
          end: parts[4]
        };
      } else if (symbol.type === ST_AREA && inside(p, 36)) {
        symbol.area = {
          borderSymbol: i32(p),
          fillColor: u16(p + 4),
          hatchMode: u16(p + 6),
          hatchColor: u16(p + 8),
          hatchWidth: u16(p + 10),
          hatchDistance: u16(p + 12),
          hatchAngle1: i16(p + 14),
          hatchAngle2: i16(p + 16),
          fillOn: u8(p + 18) !== 0,
          borderOn: u8(p + 19) !== 0,
          structureMode: u8(p + 20)
        };
        symbol.elements = elements(p + 36, u16(p + 34));
      } else if ((symbol.type === ST_TEXT || symbol.type === ST_LTEXT) && inside(p, 46)) {
        symbol.text = {
          font: pascal(p, 31),
          color: u16(p + 32),
          size: u16(p + 34),
          weight: u16(p + 36),
          italic: u8(p + 38) !== 0,
          alignment: u16(p + 44)
        };
      }
      symbols.set(symbol.number, symbol);
    }
  });

  // Objects (the status and the view type are in the index)
  const objects: IOcdObject[] = [];
  blocks(u32(12), 4 + 256 * 40).forEach(block => {
    for (let i = 0; i < 256; i++) {
      const entry = block + 4 + 40 * i;
      const position = u32(entry + 16);
      const size = u32(entry + 20);
      if (!position || !size || !inside(position, 56)) continue;
      const count = u32(position + 44);
      const textBlocks = u16(position + 48);
      const courseLength = u16(position + 50);
      const textAt = position + 56 + 8 * count;
      objects.push({
        symbol: i32(position),
        type: u8(position + 4),
        angle: i16(position + 6),
        coords: coords(position + 56, count),
        text: textBlocks ? utf16(textAt, textBlocks * 4) : '',
        // The length at 50 is not the whole string (the control description is after it): read to the end of the
        // object, up to the first null
        courseString: courseLength
          ? utf16(textAt + 8 * textBlocks, Math.max(courseLength, (position + size - textAt - 8 * textBlocks) / 2))
          : '',
        status: u8(entry + 30),
        viewType: u8(entry + 31)
      });
    }
  });

  // The georeference
  const georeference: IOcdGeoreference = { m: 15000, x: 0, y: 0, a: 0, i: 0, r: 0 };
  const georeferenceString = stringsOf(1039)[0];
  if (georeferenceString) {
    parseParameterString(georeferenceString)[1].forEach(([key, value]) => {
      const number = parseFloat(value);
      if (isNaN(number)) return;
      if (key === 'm' || key === 'x' || key === 'y' || key === 'a') georeference[key] = number;
      else if (key === 'i' || key === 'r') georeference[key] = Math.trunc(number);
    });
  }
  return { version, strings, colors, symbols, objects, georeference };
};

/** OCAD's own (uncalibrated) CMYK to RGB, as in its SVG export */
export const ocdColorHex = (color: IOcdColor) => {
  const k = color.cmyk[3] / 100;
  return `#${color.cmyk
    .slice(0, 3)
    .map(value => Math.round(255 * (1 - value / 100) * (1 - k)))
    .map(value => value.toString(16).padStart(2, '0'))
    .join('')}`;
};
