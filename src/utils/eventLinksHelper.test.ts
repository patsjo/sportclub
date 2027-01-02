import { describe, expect, it, vi } from 'vitest';
import { PostJsonData } from './api';
import { fetchSplitTimesLinks, findWinSplitsId, liveloxLinks, seriesLinks, withoutExisting } from './eventLinksHelper';
import { IEventorEvent } from './responseEventorInterfaces';

vi.mock('./api', () => ({ PostJsonData: vi.fn() }));

const livelox = (Value: unknown) => ({ HashTableEntry: { Key: 'Eventor_LiveloxEventConfigurations', Value } });
const winSplits = 'https://obasen.orientering.se/winsplits/online/sv/default.asp?page=classes&databaseId=';
const series = 'https://eventor.orientering.se/Standings/View/Series/1598';

describe('eventLinksHelper', () => {
  it('gets the event in Livelox of every race', () => {
    expect(liveloxLinks(livelox('189231,1'))).toEqual([
      { name: 'Livelox', url: 'https://www.livelox.com/Events/Show/189231' }
    ]);
    expect(liveloxLinks(livelox('193998'))).toHaveLength(1);
    expect(liveloxLinks(livelox('193998,1;193999,0'))).toEqual([
      { name: 'Livelox 1', url: 'https://www.livelox.com/Events/Show/193998' },
      { name: 'Livelox 2', url: 'https://www.livelox.com/Events/Show/193999' }
    ]);
    expect(liveloxLinks(livelox({}))).toEqual([]);
    expect(liveloxLinks({ HashTableEntry: [{ Key: 'Eventor_Message', Value: '1' }] })).toEqual([]);
    expect(liveloxLinks({})).toEqual([]);
  });

  it('only takes the race of the Swedish Eventor in WinSplits', () => {
    const events = {
      Event: [
        { Id: '1' },
        { Id: '2', Extensions: { EventRaceId: '59575', Instance: 'Norway' } },
        { Id: '3', Extensions: { EventRaceId: '59575', Instance: 'Sweden' } }
      ]
    };
    expect(findWinSplitsId(events, '59575')).toBe('3');
    expect(findWinSplitsId(events, '1')).toBeUndefined();
    expect(findWinSplitsId({ Event: events.Event[2] }, '59575')).toBe('3');
    expect(findWinSplitsId({}, '59575')).toBeUndefined();
  });

  it('gets the split times of every race, with the number of the stage', async () => {
    vi.mocked(PostJsonData)
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ Event: { Id: '7', Extensions: { EventRaceId: '12', Instance: 'Sweden' } } });
    const event = {
      EventRace: [
        { EventRaceId: '11', RaceDate: { Date: '2026-07-03' } },
        { EventRaceId: '12', RaceDate: { Date: '2026-07-04' } }
      ]
    } as unknown as IEventorEvent;
    expect(await fetchSplitTimesLinks('proxy', event, 'Sträcktider')).toEqual([
      { name: 'Sträcktider 2', url: `${winSplits}7` }
    ]);
  });

  it('gets the series from the section, not from the sections below', () => {
    const events = [
      { menuPaths: ['/B', '/A/2026'], links: [{ name: 'Serien', url: series }] },
      { menuPaths: ['/A/2026/Special'], links: [{ name: 'Annan', url: series.replace('1598', '7') }] },
      { menuPaths: ['/a/2026'], links: [{ name: 'Resultat', url: 'https://eventor.orientering.se/Events/Show/1' }] }
    ];
    expect(seriesLinks('/A/2026', events, `<a href="${series}">x</a>`, 'Poängställning')).toEqual([
      { name: 'Serien', url: series }
    ]);
    expect(seriesLinks('/A/2026', [], `<a href="${series}">x</a><a href="${series}">y</a>`, 'Poängställning')).toEqual([
      { name: 'Poängställning', url: series }
    ]);
    expect(seriesLinks('/A/2026', [], '', 'Poängställning')).toEqual([]);
  });

  it('leaves out the links that are already there', () => {
    expect(withoutExisting([{ name: 'a', url: series }], [{ url: ` ${series}` }])).toEqual([]);
    expect(withoutExisting([{ name: 'a', url: series }], [{}, undefined])).toHaveLength(1);
  });
});
