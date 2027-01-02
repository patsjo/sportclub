import { PostJsonData } from './api';
import { IEventLink, IEventPage, isDirectlyInSection } from './eventPageHelper';
import { LiveloxEventUrl } from './liveloxHelper';
import { IEventorEvent, IEventorEventRace } from './responseEventorInterfaces';

/** The links of an event that are looked up in Eventor and WinSplits, for the page of the event */

const toArray = <T>(value: T | T[] | null | undefined): T[] =>
  value == null ? [] : Array.isArray(value) ? value : [value];

/** The answer of the search on a day in WinSplits Online, only what is needed to find the race */
export interface IWinSplitsEvents {
  Event?: IWinSplitsEvent | IWinSplitsEvent[];
}
interface IWinSplitsEvent {
  Id?: string;
  /** Eventor of which country (Sweden, Norway, ...), and the id of the race there */
  Extensions?: { EventRaceId?: string; Instance?: string };
}

const WINSPLITS = 'https://obasen.orientering.se/winsplits';
const winSplitsSearchUrl = (date: string) => `${WINSPLITS}/api/events?from=${date}&to=${date}`;
const winSplitsUrl = (databaseId: string) => `${WINSPLITS}/online/sv/default.asp?page=classes&databaseId=${databaseId}`;

/** "Livelox" for an event of one race, "Livelox 2" for the second stage of an event of several days */
const raceLinkName = (name: string, index: number, nofRaces: number) => (nofRaces > 1 ? `${name} ${index + 1}` : name);

/**
 * The event in Livelox of every race. Eventor has them as "<id in Livelox>,<0 or 1>" with ";" between the races, e.g.
 * "193998,1;193999,1". There is no value when the event isn't in Livelox.
 */
export const liveloxLinks = (event: Pick<IEventorEvent, 'HashTableEntry'>): IEventLink[] => {
  const value = toArray(event.HashTableEntry).find(entry => entry.Key === 'Eventor_LiveloxEventConfigurations')?.Value;
  const ids = typeof value === 'string' ? value.split(';').map(race => /^\s*(\d+)/.exec(race)?.[1]) : [];
  return ids.flatMap((id, index) =>
    id ? [{ name: raceLinkName('Livelox', index, ids.length), url: LiveloxEventUrl(parseInt(id, 10)) }] : []
  );
};

/** The id in WinSplits of a race in the Swedish Eventor, the other countries have the same ids for other races */
export const findWinSplitsId = (events: IWinSplitsEvents | undefined, eventRaceId: string): string | undefined =>
  toArray(events?.Event).find(
    event => event.Extensions?.Instance === 'Sweden' && event.Extensions.EventRaceId === eventRaceId
  )?.Id;

const eventRaces = (event: IEventorEvent): IEventorEventRace[] => toArray(event.EventRace);

export const fetchEventorEvent = async (proxy: string, eventsUrl: string, eventId: string) => {
  const url = `${eventsUrl.replace(/\/events$/, '/event')}/${encodeURIComponent(eventId)}`;
  return PostJsonData<IEventorEvent>(proxy, { csurl: encodeURIComponent(url) }, true);
};

/** The split times of every race. Eventor sends the results to WinSplits, but doesn't tell its id there. */
export const fetchSplitTimesLinks = async (
  proxy: string,
  event: IEventorEvent,
  linkName: string
): Promise<IEventLink[]> => {
  const races = eventRaces(event);
  const ids = await Promise.all(
    races.map(async race => {
      const date = race.RaceDate?.Date;
      if (!date) return undefined;
      const csurl = encodeURIComponent(winSplitsSearchUrl(date));
      return findWinSplitsId(await PostJsonData<IWinSplitsEvents>(proxy, { csurl }, true), race.EventRaceId);
    })
  );
  return ids.flatMap((id, index) =>
    id ? [{ name: raceLinkName(linkName, index, races.length), url: winSplitsUrl(id) }] : []
  );
};

const seriesUrl = (url: string) => /^https:\/\/eventor\.orientering\.se\/Standings\/View\/Series\/\d+/i.exec(url)?.[0];

/**
 * The series that the other events in the section and its web page link to. The API of Eventor has nothing about
 * series, but the events of a series are in the same section.
 */
export const seriesLinks = (
  menuPath: string,
  events: Pick<IEventPage, 'menuPaths' | 'links'>[],
  pageHtml: string,
  linkName: string
): IEventLink[] => {
  const fromEvents = events
    // The sections below are other years or series
    .filter(event => isDirectlyInSection(event.menuPaths, menuPath))
    .flatMap(event => event.links)
    .flatMap(link => {
      const url = seriesUrl(link.url);
      return url ? [{ name: link.name, url }] : [];
    });
  const fromPage = [...pageHtml.matchAll(/href="([^"]+)"/gi)].flatMap(match => {
    const url = seriesUrl(match[1]);
    return url ? [{ name: linkName, url }] : [];
  });
  return withoutExisting([...fromEvents, ...fromPage], []);
};

/** Only the links that aren't already there, and each of them once */
export const withoutExisting = (links: IEventLink[], existing: (Partial<IEventLink> | undefined)[]): IEventLink[] =>
  links.filter(
    ({ url }, index) =>
      !existing.some(link => link?.url?.trim() === url) && links.findIndex(link => link.url === url) === index
  );
