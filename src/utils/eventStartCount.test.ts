import { describe, expect, it } from 'vitest';
import { countFromClasses, countStarters } from './eventStartCount';
import { IEventorEventClasses, IEventorResults } from './responseEventorInterfaces';

const status = (value: string) => ({ '@attributes': { value } });
const person = (value: string) => ({ Result: { CompetitorStatus: status(value) } });
const results = (ClassResult: unknown) => ({ ClassResult }) as IEventorResults;
const classes = (EventClass: unknown) => ({ EventClass }) as IEventorEventClasses;

describe('eventStartCount', () => {
  it('uses the number of starts from Eventor', () => {
    expect(
      countStarters(
        results([
          { '@attributes': { numberOfStarts: '20' }, PersonResult: person('OK') },
          { '@attributes': { numberOfStarts: '21' } }
        ])
      )
    ).toBe(41);
  });

  it('counts the result list when the number of starts is missing', () => {
    expect(
      countStarters(
        results([
          {
            '@attributes': { numberOfEntries: '4' },
            PersonResult: [person('OK'), person('MisPunch'), person('DidNotFinish'), person('DidNotStart')]
          },
          { PersonResult: person('OK') }
        ])
      )
    ).toBe(4);
  });

  it('counts every race, and the teams of a relay', () => {
    const race = (value: string) => ({ Result: { CompetitorStatus: status(value) } });
    expect(
      countStarters(results({ PersonResult: { RaceResult: [race('OK'), race('DidNotStart'), race('OK')] } }))
    ).toBe(2);
    expect(
      countStarters(
        results({
          TeamResult: [
            { TeamStatus: status('OK'), TeamMemberResult: [{}, {}, {}] },
            { RaceResult: { TeamStatus: status('MisPunch') } },
            { TeamStatus: status('DidNotStart') }
          ]
        })
      )
    ).toBe(2);
  });

  it('has no starters without results', () => {
    expect(countStarters(undefined)).toBeNull();
    expect(countStarters(results(undefined))).toBeNull();
  });

  it('uses the starts of the classes, otherwise the entries', () => {
    const eventClass = (attributes: object, noOfStarts: string) => ({
      '@attributes': attributes,
      ClassRaceInfo: { '@attributes': { noOfStarts } }
    });
    expect(countFromClasses(classes([eventClass({ numberOfEntries: '10' }, '8')]))).toBe(8);
    expect(countFromClasses(classes(eventClass({ numberOfEntries: '10' }, '0')))).toBe(10);
    expect(countFromClasses(classes(eventClass({ numberOfEntries: '10', teamEntry: 'Y' }, '30')))).toBe(10);
    expect(countFromClasses(classes(undefined))).toBeNull();
  });
});
