/**
 * An SVG advertisement made ready for the PDF of the server (php/include/mapExportPdf.php), which draws paths, shapes,
 * groups, transforms, clip paths, text (in Helvetica) and PNG/JPEG images, but not CSS classes, <use>, gradients,
 * masks or filters. The SVG is put in the page (in a shadow root, so its <style> stays there), every element gets
 * the style the browser computes for it as attributes, <use> is replaced by a copy of what it uses, a gradient by
 * the average colour of its stops; what can't be drawn is removed and told about.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
/** The longer side of the size of the picture (its width and height, as the size of a PNG) */
const AD_SVG_SIZE = 1000;

/** What was changed so the PDF can draw it */
export type AdSvgWarning = 'text' | 'gradient' | 'effects' | 'image';

export interface IAdSvg {
  svg: string;
  width: number;
  height: number;
  warnings: AdSvgWarning[];
}

const SHAPES = ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'];
/** The elements that are kept (the rest is removed) */
const KEPT = ['svg', 'g', 'a', 'text', 'tspan', 'image', 'clipPath', 'defs', ...SHAPES];
/** The attributes that are kept, besides the style that is computed */
const GEOMETRY = [
  'x',
  'y',
  'width',
  'height',
  'viewBox',
  'preserveAspectRatio',
  'transform',
  'd',
  'points',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x1',
  'y1',
  'x2',
  'y2',
  'id',
  'clipPathUnits'
];
/** The inherited style, written where it isn't the same as of the parent */
const INHERITED = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'visibility',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor'
];

const lengthInPx = (value: string | null) => {
  const match = /^\s*([-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(value ?? '');
  if (!match) return undefined;
  const n = parseFloat(match[1]);
  const factor: Record<string, number> = { '': 1, px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 96 / 72, pc: 16 };
  const unit = match[2].toLowerCase();
  return unit in factor && n > 0 ? n * factor[unit] : undefined;
};

const round = (value: number) => String(Math.round(value * 1000) / 1000);

/** rgb()/rgba() of the browser as #rrggbb and the opacity */
const parseColor = (value: string): { hex: string; alpha: number } | undefined => {
  const match = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+)(%?))?\s*\)/.exec(value);
  if (!match) return undefined;
  const hex =
    '#' +
    [match[1], match[2], match[3]]
      .map(c =>
        Math.max(0, Math.min(255, Math.round(parseFloat(c))))
          .toString(16)
          .padStart(2, '0')
      )
      .join('');
  const alpha = match[4] == null ? 1 : parseFloat(match[4]) / (match[5] ? 100 : 1);
  return { hex, alpha };
};

const referencedId = (value: string | null) => {
  const match = /url\(\s*["']?#([^"')\s]+)["']?\s*\)/.exec(value ?? '');
  return match ? match[1] : undefined;
};

const hrefOf = (element: Element) => element.getAttribute('href') ?? element.getAttributeNS(XLINK_NS, 'href');

/** <use> replaced by a copy of what it uses (a <symbol> as an <svg>), the copies without ids */
const replaceUses = (root: SVGSVGElement, viewBox: number[]) => {
  for (let pass = 0; pass < 10; pass++) {
    const uses = Array.from(root.getElementsByTagNameNS(SVG_NS, 'use'));
    if (uses.length === 0) return;
    uses.forEach(use => {
      const id = hrefOf(use)?.replace(/^#/, '');
      const used = id ? root.querySelector(`[id="${CSS.escape(id)}"]`) : null;
      if (!used || used.contains(use)) {
        use.remove();
        return;
      }
      const x = parseFloat(use.getAttribute('x') ?? '0') || 0;
      const y = parseFloat(use.getAttribute('y') ?? '0') || 0;
      const inClip = !!use.closest('clipPath');
      let copy: Element;
      if (used.localName === 'symbol') {
        copy = root.ownerDocument.createElementNS(SVG_NS, 'svg');
        Array.from(used.childNodes).forEach(child => copy.appendChild(child.cloneNode(true)));
        ['viewBox', 'preserveAspectRatio', 'class', 'style'].forEach(name => {
          const value = used.getAttribute(name);
          if (value != null) copy.setAttribute(name, value);
        });
        copy.setAttribute('x', round(x));
        copy.setAttribute('y', round(y));
        copy.setAttribute('width', use.getAttribute('width') ?? round(viewBox[2]));
        copy.setAttribute('height', use.getAttribute('height') ?? round(viewBox[3]));
      } else if (inClip && SHAPES.includes(used.localName)) {
        // A clip path draws only its shapes, not groups
        copy = used.cloneNode(true) as Element;
      } else {
        copy = root.ownerDocument.createElementNS(SVG_NS, 'g');
        copy.appendChild(used.cloneNode(true));
        const transform = [use.getAttribute('transform') ?? '', x || y ? `translate(${round(x)} ${round(y)})` : '']
          .join(' ')
          .trim();
        if (transform) copy.setAttribute('transform', transform);
      }
      // The use gives its style to the copy
      Array.from(use.attributes).forEach(attribute => {
        if (!['x', 'y', 'width', 'height', 'href', 'xlink:href', 'transform', 'id'].includes(attribute.name)) {
          if (!copy.hasAttribute(attribute.name)) copy.setAttribute(attribute.name, attribute.value);
        }
      });
      copy.removeAttribute('id');
      copy.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
      use.replaceWith(copy);
    });
  }
};

/** The average colour of the stops of a gradient (also of the gradient it is made from) */
const gradientColor = (root: Element, id: string) => {
  let gradient = root.querySelector(`[id="${CSS.escape(id)}"]`);
  for (let i = 0; gradient && i < 5 && gradient.getElementsByTagNameNS(SVG_NS, 'stop').length === 0; i++) {
    const from = hrefOf(gradient)?.replace(/^#/, '');
    gradient = from ? root.querySelector(`[id="${CSS.escape(from)}"]`) : null;
  }
  const stops = gradient ? Array.from(gradient.getElementsByTagNameNS(SVG_NS, 'stop')) : [];
  const colors = stops
    .map(stop => {
      const computed = getComputedStyle(stop);
      const color = parseColor(computed.getPropertyValue('stop-color'));
      return color
        ? { ...color, alpha: color.alpha * (parseFloat(computed.getPropertyValue('stop-opacity')) || 0) }
        : null;
    })
    .filter((color): color is { hex: string; alpha: number } => !!color);
  if (colors.length === 0) return undefined;
  const channel = (k: number) =>
    Math.round(colors.reduce((sum, c) => sum + parseInt(c.hex.slice(1 + 2 * k, 3 + 2 * k), 16), 0) / colors.length);
  return {
    hex: '#' + [0, 1, 2].map(k => channel(k).toString(16).padStart(2, '0')).join(''),
    alpha: colors.reduce((sum, c) => sum + c.alpha, 0) / colors.length
  };
};

/** The style of the element as the PDF reads it (a colour as #rrggbb, lengths in user units) */
const drawnStyle = (root: Element, element: Element, warnings: Set<AdSvgWarning>) => {
  const computed = getComputedStyle(element);
  const style: Record<string, string> = {};
  INHERITED.forEach(name => {
    style[name] = computed.getPropertyValue(name).trim();
  });
  ['fill', 'stroke'].forEach(name => {
    const value = style[name];
    let color: { hex: string; alpha: number } | undefined;
    if (value.startsWith('url(')) {
      const id = referencedId(value);
      color = id ? gradientColor(root, id) : undefined;
      if (!color) {
        // A pattern or a missing gradient: the colour after it, else none
        color = parseColor(value.replace(/url\([^)]*\)/, ''));
        warnings.add('effects');
      } else {
        warnings.add('gradient');
      }
    } else if (value !== 'none') {
      color = parseColor(value);
    }
    if (!color || color.alpha <= 0) {
      style[name] = 'none';
    } else {
      style[name] = color.hex;
      const opacity = `${name}-opacity`;
      if (color.alpha < 1) style[opacity] = round((parseFloat(style[opacity]) || 1) * color.alpha);
    }
  });
  ['stroke-width', 'font-size', 'stroke-miterlimit'].forEach(name => {
    const value = parseFloat(style[name]);
    style[name] = Number.isFinite(value) ? round(value) : '';
  });
  style['stroke-dasharray'] =
    style['stroke-dasharray'] === 'none' || style['stroke-dasharray'] === ''
      ? 'none'
      : style['stroke-dasharray']
          .split(/[\s,]+/)
          .map(part => round(parseFloat(part) || 0))
          .join(' ');
  style['font-weight'] = parseInt(style['font-weight']) >= 600 || style['font-weight'] === 'bold' ? 'bold' : 'normal';
  style['font-style'] = /italic|oblique/.test(style['font-style']) ? 'italic' : 'normal';
  return { style, opacity: parseFloat(computed.getPropertyValue('opacity')), display: computed.display, computed };
};

/** The SVG of an advertisement made so the PDF of the server draws it as the browser shows it */
export const prepareAdSvg = (text: string): IAdSvg => {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) {
    // Entities are not read by the server; Illustrator writes them only in old files
    text = text.replace(/<!DOCTYPE[^>[]*(\[[^\]]*\])?\s*>/i, '');
  }
  const parsed = new DOMParser().parseFromString(text, 'image/svg+xml');
  const source = parsed.documentElement;
  if (parsed.getElementsByTagName('parsererror').length > 0 || source.localName !== 'svg') {
    throw new Error('svg');
  }
  const warnings = new Set<AdSvgWarning>();

  // Put in the page (hidden), so the browser computes the style and the size
  const host = document.createElement('div');
  // Not visibility (it is inherited), nothing of the page inherited either
  host.style.cssText =
    'all:initial;position:absolute;left:-10000px;top:0;width:1000px;height:1000px;overflow:hidden;opacity:0;pointer-events:none';
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const root = document.importNode(source, true) as unknown as SVGSVGElement;
  shadow.appendChild(root);
  try {
    let viewBox = (root.getAttribute('viewBox') ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (viewBox.length !== 4 || viewBox.some(n => !Number.isFinite(n)) || viewBox[2] <= 0 || viewBox[3] <= 0) {
      const width = lengthInPx(root.getAttribute('width'));
      const height = lengthInPx(root.getAttribute('height'));
      if (width && height) {
        viewBox = [0, 0, width, height];
      } else {
        const box = root.getBBox();
        if (box.width <= 0 || box.height <= 0) throw new Error('svg');
        viewBox = [box.x, box.y, box.width, box.height];
      }
    }
    replaceUses(root, viewBox);

    const output = document.implementation.createDocument(SVG_NS, 'svg', null);
    const outRoot = output.documentElement;
    const longer = Math.max(viewBox[2], viewBox[3]);
    const width = Math.max(1, Math.round((AD_SVG_SIZE * viewBox[2]) / longer));
    const height = Math.max(1, Math.round((AD_SVG_SIZE * viewBox[3]) / longer));
    outRoot.setAttribute('viewBox', viewBox.map(round).join(' '));
    outRoot.setAttribute('width', String(width));
    outRoot.setAttribute('height', String(height));
    const prefix = `ad${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}-`;
    // The clip paths get new ids (the server allows only letters, digits and _.:-)
    const clipIds = new Map(
      Array.from(root.getElementsByTagNameNS(SVG_NS, 'clipPath')).map((clip, i) => [clip.id, `${prefix}${i}`])
    );

    // The style of the root on a group, all of it, the elements in it only what is not the same
    const copy = (element: Element, parentStyle: Record<string, string> | null, inClip: boolean): Element | null => {
      const name = element.localName;
      if (element.namespaceURI !== SVG_NS || !KEPT.includes(name)) {
        if (['linearGradient', 'radialGradient', 'symbol', 'style', 'title', 'desc', 'metadata'].includes(name)) {
          return null;
        }
        if (['mask', 'filter', 'pattern', 'foreignObject', 'marker'].includes(name)) warnings.add('effects');
        return null;
      }
      const out = output.createElementNS(SVG_NS, name === 'svg' && element === root ? 'g' : name === 'a' ? 'g' : name);
      GEOMETRY.forEach(attribute => {
        if (element === root && ['x', 'y', 'width', 'height', 'viewBox', 'preserveAspectRatio'].includes(attribute))
          return;
        const value = element.getAttribute(attribute);
        if (value == null) return;
        if (attribute === 'id') {
          if (name === 'clipPath' && clipIds.has(value)) out.setAttribute('id', clipIds.get(value)!);
          return;
        }
        if (value.trim().endsWith('%') && ['x', 'y', 'width', 'height'].includes(attribute)) {
          // A percentage of the picture (the PDF reads only user units)
          const whole = ['x', 'width'].includes(attribute) ? viewBox[2] : viewBox[3];
          out.setAttribute(attribute, round(((parseFloat(value) || 0) * whole) / 100));
          return;
        }
        out.setAttribute(attribute, value);
      });
      if (name === 'image') {
        const href = hrefOf(element) ?? '';
        if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=\s]+$/.test(href)) {
          warnings.add('image');
          return null;
        }
        out.setAttribute('href', href.replace(/\s/g, ''));
      }
      let style = parentStyle;
      if (!inClip && name !== 'clipPath' && name !== 'defs') {
        const drawn = drawnStyle(root, element, warnings);
        if (drawn.display === 'none') return null;
        Object.entries(drawn.style).forEach(([property, value]) => {
          if (value !== '' && (!parentStyle || parentStyle[property] !== value)) out.setAttribute(property, value);
        });
        style = drawn.style;
        if (drawn.opacity < 1) out.setAttribute('opacity', round(drawn.opacity));
        const clip = referencedId(drawn.computed.getPropertyValue('clip-path'));
        if (clip && clipIds.has(clip)) out.setAttribute('clip-path', `url(#${clipIds.get(clip)})`);
        if (
          drawn.computed.getPropertyValue('mask').startsWith('url(') ||
          drawn.computed.getPropertyValue('filter').startsWith('url(')
        ) {
          warnings.add('effects');
        }
        if (name === 'text') {
          warnings.add('text');
          // As the PDF writes it
          out.setAttribute('font-family', 'Helvetica, Arial, sans-serif');
        }
      }
      Array.from(element.childNodes).forEach(child => {
        if (name === 'defs' && (child as Element).localName !== 'clipPath') {
          // What a <use> used is copied already, only the clip paths are needed
          return;
        }
        if (child.nodeType === Node.ELEMENT_NODE) {
          const childCopy = copy(child as Element, style, inClip || name === 'clipPath');
          if (childCopy) out.appendChild(childCopy);
        } else if (child.nodeType === Node.TEXT_NODE && (name === 'text' || name === 'tspan')) {
          out.appendChild(output.createTextNode(child.nodeValue ?? ''));
        }
      });
      if (['g', 'defs', 'clipPath'].includes(out.localName) && out.childNodes.length === 0) return null;
      return out;
    };
    const content = copy(root, null, false);
    if (!content || !content.querySelector([...SHAPES, 'text', 'image'].join(','))) throw new Error('svg');
    outRoot.appendChild(content);
    return { svg: new XMLSerializer().serializeToString(output), width, height, warnings: Array.from(warnings) };
  } finally {
    host.remove();
  }
};
