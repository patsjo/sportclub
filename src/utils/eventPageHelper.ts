import { IMenu } from '../models/htmlEditorModel';
import { INewsFileProps } from '../models/newsModel';
import { ISimpleHtmlNode, parseSimpleHtml } from './simpleHtml';

/** An event on the event map, from eventmap/jsonEventMapQuery.php */
export interface IEventRow {
  eventId: string;
  source: 'eventor' | 'legacy';
  name: string;
  date: string | null;
  classificationId: string | null;
  longitude: number;
  latitude: number;
  startCount: number | null;
  url: string | null;
  orderBy: number;
  eventStatus: string | null;
  /** The sections of the web page, the same paths as in the menu, e.g. /Arrangemang/Sommarserien/2026 */
  menuPaths?: string[];
  place?: string | null;
}

export interface IEventLink {
  name: string;
  url: string;
}

/** The name of the link to a video without a caption, a link must have a name */
export const defaultVideoName = 'YouTube';

export interface IEventFile extends INewsFileProps {
  caption: string;
}

/** An event with the content of its page */
export interface IEventPage extends IEventRow {
  /** HTML from the editor of the web pages, see descriptionHtml */
  description: string;
  links: IEventLink[];
  files: IEventFile[];
}

type EventKey = Pick<IEventRow, 'eventId' | 'source'>;

export const eventPagePath = ({ source, eventId }: EventKey) =>
  `/eventmap/event/${source}/${encodeURIComponent(eventId)}`;

/**
 * The id for reactions and comments, that only may have A-Z, a-z, 0-9, _ and -.
 * Other characters in an id made by hand become their code, so that two events never share the comments.
 */
export const eventSocialId = ({ source, eventId }: EventKey) =>
  `${source}-${eventId.replace(/[^A-Za-z0-9-]/g, c => `_${c.charCodeAt(0).toString(16)}`)}`;

export const hasPageContent = (event: IEventPage) =>
  event.description.length > 0 || event.links.length > 0 || event.files.length > 0;

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const simpleNodesToHtml = (nodes: ISimpleHtmlNode[]): string =>
  nodes
    .map(node => {
      if (!node.tag) return escapeHtml(node.text ?? '');
      const inner = simpleNodesToHtml(node.children);
      if (node.tag !== 'a') return `<${node.tag}>${inner}</${node.tag}>`;
      return node.href ? `<a href="${escapeHtml(node.href)}">${inner}</a>` : inner;
    })
    .join('');

/**
 * The text of an event for the editor of the web pages. The editor always saves blocks (<p>, <h2>, <figure>, ...),
 * a text without them is plain text with the simple tags, where new lines become paragraphs and line breaks.
 */
export const descriptionHtml = (description: string): string => {
  const text = description.trim();
  if (!text || /^<(p|h[1-6]|ul|ol|blockquote|figure|table|hr|div)\b/i.test(text)) return text;
  return simpleNodesToHtml(parseSimpleHtml(text))
    .split(/(?:\r?\n){2,}/)
    .map(paragraph => `<p>${paragraph.replace(/\r?\n/g, '<br>')}</p>`)
    .join('');
};

/** Upper/lower case and spaces are ignored, the same as when a web page is found by its path */
const normalizePath = (path: string) => path.toLocaleLowerCase().replace(/\s+/g, '');

export const isSamePath = (a: string | null | undefined, b: string) => !!a && normalizePath(a) === normalizePath(b);

/** One of the sections is the section itself, not one below it */
export const isDirectlyInSection = (menuPaths: string[] | undefined, section: string) =>
  !!menuPaths?.some(path => isSamePath(path, section));

/** One of the sections is the section or one below it */
export const isInSection = (menuPaths: string[] | undefined, section: string) =>
  !!menuPaths?.some(path => `${normalizePath(path)}/`.startsWith(`${normalizePath(section)}/`));

export const isValidSection = (path: string) => /^(\/[^/]+)+$/.test(path);

/** Every folder and page in the menu, the sections an event can be in */
export const menuSections = (menu?: IMenu): string[] =>
  menu
    ? [
        ...menu.menuItems.filter(item => item.pageId).map(item => item.menuPath),
        ...menu.subMenus.flatMap(subMenu => [subMenu.menuPath, ...menuSections(subMenu.subMenus)])
      ].filter((path, index, all) => all.findIndex(p => isSamePath(p, path)) === index)
    : [];

/**
 * The sections that have events, also the ones above them that collect several, for a filter.
 * A top level that all events share (e.g. /Arrangemang) says nothing and is left out.
 */
export const usedSections = (events: Pick<IEventRow, 'menuPaths'>[]): { path: string; label: string }[] => {
  const paths = new Map<string, string>();
  const direct = new Set<string>();
  events.forEach(({ menuPaths }) =>
    menuPaths?.forEach(menuPath => {
      direct.add(normalizePath(menuPath));
      const parts = menuPath.split('/').filter(Boolean);
      parts.forEach((_, index) => {
        const path = `/${parts.slice(0, index + 1).join('/')}`;
        if (!paths.has(normalizePath(path))) paths.set(normalizePath(path), path);
      });
    })
  );
  const all = [...paths.entries()];
  const topLevels = all.filter(([, path]) => path.lastIndexOf('/') === 0);
  const onlyTop = topLevels.length === 1 && !direct.has(topLevels[0][0]) ? topLevels[0][1] : undefined;
  return all
    .filter(([, path]) => path !== onlyTop)
    .map(([, path]) => ({
      path,
      label: path
        .split('/')
        .filter(Boolean)
        .slice(onlyTop ? 1 : 0)
        .join(' / ')
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'sv', { numeric: true }));
};

/** The latest year first, in the year as a program with the first event first (the server sorts by date) */
export const groupByYear = <T extends Pick<IEventRow, 'date'>>(events: T[]): { year: string; events: T[] }[] => {
  const years = [...new Set(events.map(e => e.date?.slice(0, 4) ?? ''))].sort().reverse();
  return years.map(year => ({ year, events: events.filter(e => (e.date?.slice(0, 4) ?? '') === year) }));
};

export const eventorResultUrl = (eventorUrl: string, eventId: string) =>
  `${eventorUrl}/ResultList?eventId=${encodeURIComponent(eventId)}&groupBy=EventClass`;

/** e.g. 7 maj 2026 */
export const formatEventDate = (date: string | null, language: string) =>
  date
    ? new Date(`${date}T12:00:00`).toLocaleDateString(language, { day: 'numeric', month: 'long', year: 'numeric' })
    : '';
