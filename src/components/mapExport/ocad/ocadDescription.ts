// The control description (IOF) of a course part, drawn with the control description symbols of the OCAD file: eight
// boxes across (A-H), one row for each start, control, marked route and the finish. The SVG is in boxes (one box is 1
// wide and 1 high), so it can be printed in any size: the server scales it to the height of a row in mm.
import { Drawing, formatNumber, placeElements, Point, PT } from './ocadDrawing';
import { IOcdFile, IOcdPoint, IOcdSymbol } from './ocdFile';
import { IRelayDescription } from './relay';

export interface IOcadDescription {
  /** SVG elements, the description from (0, 0) to (8, rows) */
  svg: string;
  rows: number;
}

/** The columns C-H of a start or a control: the description symbols (e.g. "1.009") and the dimensions (F) */
export interface IDescriptionColumns {
  C?: string;
  D?: string;
  E?: string;
  F?: string;
  G?: string;
  H?: string;
}

export type DescriptionRow =
  | { kind: 'title'; text: string }
  | { kind: 'course'; name: string; length: string; climb: string }
  | { kind: 'start'; columns: IDescriptionColumns }
  | { kind: 'control'; number: string; code: string; columns: IDescriptionColumns }
  /** A marked route between controls, or from the map issue to the start (meters) */
  | { kind: 'marked'; length: number }
  | { kind: 'finish'; length: number; marked: boolean }
  /** The map exchange at the end of a part */
  | { kind: 'exchange' };

export const DESCRIPTION_COLUMNS = 8;
// The description symbols are drawn for a box of 5 mm (paper units, 1/100 mm)
const BOX = 500;
const symbolColumns: (keyof IDescriptionColumns)[] = ['C', 'D', 'E', 'F', 'G', 'H'];

/** "1.009" as the symbol number 1009 (1.009 in OCAD), null for a kind of feature only ("1.0", "0.1") */
export const descriptionSymbolNumber = (value: string) => {
  const match = /^(\d+)\.(\d{3})$/.exec(value.trim());
  return match ? parseInt(match[1], 10) * 1000 + parseInt(match[2], 10) : null;
};

const point = (x: number, y: number): IOcdPoint => ({ x, y, fx: 0, fy: 0 });

/** The control description of the rows */
/** The control description in black and white (as printed by the IOF): every colour but white is black, not transparent */
export const blackAndWhite = (svg: string) =>
  svg
    .replace(/#[0-9a-fA-F]{6}\b/g, color => (color.toLowerCase() === '#ffffff' ? color : '#000000'))
    .replace(/ opacity="[0-9.]+"/g, '');

/**
 * Draws the rows of a control description on the drawing (paper units with y up as in OCAD: the box (column, row) has
 * its middle at ((column + 0.5) * BOX, -(row + 0.5) * BOX)). Without the number of a control and the length of the
 * course and the finish when they are left out (a relay course, where the server writes them for each map).
 */
const descriptionPainter = (file: IOcdFile, drawing: Drawing, warn: (text: string) => void) => {
  const symbolOf = (number: number) => file.symbols.get(number);
  const textSymbol = (number: number) => symbolOf(number)?.text;
  // The text symbols: number, code, header, length, dimensions
  const numberText = textSymbol(19001);
  const codeText = textSymbol(19002) ?? numberText;
  const headerText = textSymbol(19003) ?? codeText;
  const lengthText = textSymbol(19004) ?? headerText;
  const sizeText = textSymbol(19005) ?? lengthText;
  const black = numberText?.color ?? [...file.colors.keys()][0] ?? 0;
  const lineOf = (number: number, width: number): [number, number] => {
    const line = symbolOf(number)?.line;
    return line ? [line.color, line.width] : [black, width];
  };
  const thick = lineOf(18001, 50);
  const thin = lineOf(18002, 25);
  const middle = (column: number, row: number): Point => [(column + 0.5) * BOX, -(row + 0.5) * BOX];

  const symbol = (value: string | undefined, column: number, row: number) => {
    const number = value ? descriptionSymbolNumber(value) : null;
    // "1.0" or "0.1" is only the kind of feature (no symbol)
    if (number === null) return;
    const found = symbolOf(number);
    if (!found) {
      warn(`description symbol ${value}`);
      return;
    }
    placeSymbol(found, ...middle(column, row));
  };
  const placeSymbol = (found: IOcdSymbol, x: number, y: number) => placeElements(drawing, found.elements, x, y, 0);
  const text = (
    style: typeof numberText,
    value: string,
    x: number,
    row: number,
    anchor = 'middle',
    maxWidth = Infinity
  ) => {
    if (!value) return;
    let size = ((style?.size ?? 100) / 10) * PT;
    // Smaller when it is too wide (about 0.55 of the size for each character)
    const width = 0.55 * size * value.length;
    if (width > maxWidth) size *= maxWidth / width;
    drawing.text(
      style?.color ?? black,
      x,
      -(row + 0.5) * BOX - 0.36 * size,
      size,
      anchor,
      (style?.weight ?? 400) >= 600,
      value
    );
  };
  const line = ([color, width]: [number, number], x0: number, y0: number, x1: number, y1: number) =>
    drawing.stroke(color, width, [[point(x0 * BOX, -y0 * BOX), point(x1 * BOX, -y1 * BOX)]], ['butt', 'miter']);
  const dashes = (from: number, to: number, row: number) => {
    const dash = symbolOf(16001);
    if (!dash) {
      line(thin, from, row + 0.5, to, row + 0.5);
      return;
    }
    const count = Math.max(1, Math.round((to - from) / 0.8));
    for (let i = 0; i < count; i++)
      placeSymbol(dash, (from + ((i + 0.5) * (to - from)) / count) * BOX, -(row + 0.5) * BOX);
  };
  const meters = (length: number) => `${Math.round(length / 10) * 10} m`;
  const W = DESCRIPTION_COLUMNS;

  /** The row at the index, the number and the lengths only when withValues */
  const row = (r: DescriptionRow, index: number, withValues = true) => {
    switch (r.kind) {
      case 'title':
        text(headerText, r.text, (W / 2) * BOX, index, 'middle', (W - 0.4) * BOX);
        break;
      case 'course':
        text(headerText, r.name, 1.5 * BOX, index, 'middle', 2.8 * BOX);
        if (withValues) text(lengthText, r.length, 4.5 * BOX, index, 'middle', 2.8 * BOX);
        text(lengthText, r.climb, 7 * BOX, index, 'middle', 1.8 * BOX);
        line(thin, 3, index, 3, index + 1);
        line(thin, 6, index, 6, index + 1);
        break;
      case 'start':
      case 'control': {
        if (r.kind === 'start') {
          const start = symbolOf(17001);
          if (start) placeSymbol(start, ...middle(0, index));
        } else {
          if (withValues) text(numberText, r.number, 0.5 * BOX, index, 'middle', 0.9 * BOX);
          text(codeText, r.code, 1.5 * BOX, index, 'middle', 0.9 * BOX);
        }
        symbolColumns.forEach((column, i) => {
          const value = r.columns[column];
          if (column === 'F' && value && descriptionSymbolNumber(value) === null) {
            text(sizeText, value.replace('*', 'x'), 5.5 * BOX, index, 'middle', 0.9 * BOX);
          } else symbol(value, i + 2, index);
        });
        break;
      }
      case 'marked':
        text(lengthText, meters(r.length), (W / 2) * BOX, index);
        dashes(0.3, W / 2 - 1, index);
        dashes(W / 2 + 1, W - 0.3, index);
        break;
      case 'finish': {
        const circle = symbolOf(17002);
        const finish = symbolOf(17003);
        if (circle) placeSymbol(circle, ...middle(0, index));
        if (finish) placeSymbol(finish, ...middle(W - 1, index));
        if (withValues) text(lengthText, meters(r.length), (W / 2) * BOX, index);
        if (r.marked) finishDashes(index);
        break;
      }
      case 'exchange': {
        const exchange = symbolOf(15006);
        if (exchange) placeSymbol(exchange, ...middle(W / 2 - 0.5, index));
        else text(lengthText, '<->', (W / 2) * BOX, index);
        break;
      }
    }
  };
  /** The dashes of a marked route to the finish */
  const finishDashes = (index: number) => {
    dashes(1, W / 2 - 1, index);
    dashes(W / 2 + 1, W - 1, index);
  };
  /** The boxes of a start or control, the thick lines between C and D and between F and G */
  const boxes = (index: number) => {
    for (let column = 1; column < W; column++) {
      line(column === 3 || column === 6 ? thick : thin, column, index, column, index + 1);
    }
  };
  /** Size (boxes) and bold of a text symbol */
  const style = (s: typeof numberText): [number, boolean] => [
    ((s?.size ?? 100) / 10) * (PT / BOX),
    (s?.weight ?? 400) >= 600
  ];
  return {
    row,
    boxes,
    finishDashes,
    line,
    thick,
    thin,
    styles: { number: style(numberText), length: style(lengthText), header: style(headerText) }
  };
};

/** The control description of the rows */
export const drawDescription = (
  file: IOcdFile,
  rows: DescriptionRow[],
  warn: (text: string) => void
): IOcadDescription => {
  const drawing = new Drawing(file, (x, y): Point => [x / BOX, -y / BOX], 1 / BOX, warn);
  drawing.measure = false;
  const paint = descriptionPainter(file, drawing, warn);

  // The rows of controls since the start, for the thick line under every third
  let controlsInGroup = 0;
  const horizontal: [number, boolean][] = [];
  // The rows with the boxes of the columns (start and controls)
  const boxed: number[] = [];
  rows.forEach((row, index) => {
    paint.row(row, index);
    if (row.kind === 'course') controlsInGroup = 0;
    if (row.kind === 'start' || row.kind === 'control') {
      boxed.push(index);
      if (row.kind === 'control') controlsInGroup++;
    }
    horizontal.push([index + 1, row.kind === 'course' || (row.kind === 'control' && controlsInGroup % 3 === 0)]);
  });
  // The boxes, the thick lines between C and D and between F and G
  boxed.forEach(paint.boxes);
  horizontal
    .slice(0, -1)
    .forEach(([y, isThick]) => paint.line(isThick ? paint.thick : paint.thin, 0, y, DESCRIPTION_COLUMNS, y));
  // The frame around it all
  const h = rows.length;
  const half = paint.thick[1] / BOX / 2;
  paint.line(paint.thick, -half, 0, DESCRIPTION_COLUMNS + half, 0);
  paint.line(paint.thick, -half, h, DESCRIPTION_COLUMNS + half, h);
  paint.line(paint.thick, 0, 0, 0, h);
  paint.line(paint.thick, DESCRIPTION_COLUMNS, 0, DESCRIPTION_COLUMNS, h);
  return {
    svg: blackAndWhite(`<path fill="#ffffff" d="M0 0H${DESCRIPTION_COLUMNS}V${formatNumber(h)}H0Z"/>` + drawing.svg()),
    rows: h
  };
};

/**
 * What doesn't change in each row of the control description of a relay course (see IRelayDescription): each row by
 * its key drawn in row 0 without the number and the lengths, the boxes of a start or control with it, in black and
 * white. With the sizes of the texts and the lines that the server writes.
 */
export const drawRelayDescriptionRows = (
  file: IOcdFile,
  rows: Map<string, DescriptionRow>,
  warn: (text: string) => void
): IRelayDescription => {
  const drawingOf = () => {
    const drawing = new Drawing(file, (x, y): Point => [x / BOX, -y / BOX], 1 / BOX, warn);
    drawing.measure = false;
    return drawing;
  };
  const svgs: Record<string, string> = {};
  rows.forEach((row, key) => {
    const drawing = drawingOf();
    const paint = descriptionPainter(file, drawing, warn);
    paint.row(row, 0, false);
    if (row.kind === 'start' || row.kind === 'control') paint.boxes(0);
    svgs[key] = blackAndWhite(drawing.svg());
  });
  const dashesDrawing = drawingOf();
  const paint = descriptionPainter(file, dashesDrawing, warn);
  paint.finishDashes(0);
  svgs.dashes = blackAndWhite(dashesDrawing.svg());
  return {
    rows: svgs,
    ...paint.styles,
    thick: paint.thick[1] / BOX,
    thin: paint.thin[1] / BOX
  };
};
