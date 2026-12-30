import {
  IEventorClassResult,
  IEventorEventClasses,
  IEventorResults,
  IEventorResultStatus
} from './responseEventorInterfaces';

const toArray = <T>(value: T | T[] | null | undefined): T[] =>
  value == null ? [] : Array.isArray(value) ? value : [value];

const toNumber = (value: string | undefined): number => parseInt(value ?? '', 10) || 0;

const notStarted = ['DidNotStart', 'Cancelled', 'NotCompeting'];

const hasStarted = (status: IEventorResultStatus | undefined) =>
  !notStarted.includes(status?.['@attributes']?.value ?? 'DidNotStart');

const countClass = (classResult: IEventorClassResult): number => {
  // Eventor leaves out numberOfStarts for some events, although they have a result list
  const numberOfStarts = parseInt(classResult['@attributes']?.numberOfStarts ?? '', 10);
  if (!isNaN(numberOfStarts)) return numberOfStarts;

  const persons = toArray(classResult.PersonResult).flatMap(person =>
    person.RaceResult
      ? toArray(person.RaceResult).map(race => race.Result?.CompetitorStatus)
      : [person.Result?.CompetitorStatus]
  );
  // The teams and not the runners, the same as numberOfStarts
  const teams = toArray(classResult.TeamResult).flatMap(team =>
    team.RaceResult ? toArray(team.RaceResult).map(race => race.TeamStatus) : [team.TeamStatus]
  );
  return [...persons, ...teams].filter(hasStarted).length;
};

/** The starters (teams in a relay) of all classes and races, null when there are no results */
export const countStarters = (results: IEventorResults | IEventorResults[] | undefined): number | null =>
  toArray(results)
    .flatMap(list => toArray(list.ClassResult))
    .reduce((total, classResult) => total + countClass(classResult), 0) || null;

/** For an event without a result list: the starters if Eventor has them, otherwise the entries */
export const countFromClasses = (classes: IEventorEventClasses | undefined): number | null => {
  const eventClasses = toArray(classes?.EventClass);
  // For a relay noOfStarts is the runners on every leg
  const isRelay = eventClasses.some(
    eventClass => eventClass['@attributes']?.teamEntry === 'Y' || toNumber(eventClass['@attributes']?.numberOfLegs) > 1
  );
  const starts = isRelay
    ? 0
    : eventClasses
        .flatMap(eventClass => toArray(eventClass.ClassRaceInfo))
        .reduce((total, race) => total + toNumber(race['@attributes']?.noOfStarts), 0);
  return (
    starts ||
    eventClasses.reduce((total, eventClass) => total + toNumber(eventClass['@attributes']?.numberOfEntries), 0) ||
    null
  );
};
