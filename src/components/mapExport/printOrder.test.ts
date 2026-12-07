import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import { printFirstDate, printInfoProblem, printLastDate, validPrintPhone } from './mapExportHelper';
import { printSettingsProblem, validPrintEmail } from './PrintSettingsFields';

const today = dayjs('2026-12-06T15:30:00');
const info = { date: '2026-12-13', name: 'Kalle Anka', phone: '070-123 45 67', message: '' };

describe('printFirstDate and printLastDate', () => {
  it('is the days from today, and a year from today', () => {
    expect(printFirstDate(7, today)).toBe('2026-12-13');
    expect(printFirstDate(0, today)).toBe('2026-12-06');
    expect(printFirstDate(-3, today)).toBe('2026-12-06');
    expect(printLastDate(today)).toBe('2027-12-06');
  });
});

describe('validPrintPhone', () => {
  it('accepts Swedish and international numbers, not text', () => {
    expect(validPrintPhone('070-123 45 67')).toBe(true);
    expect(validPrintPhone(' +46 (0)70 123 45 67 ')).toBe(true);
    expect(validPrintPhone('12345')).toBe(false);
    expect(validPrintPhone('ring mig')).toBe(false);
  });
});

describe('printInfoProblem', () => {
  it('is nothing when the date is far enough ahead and the contact is given', () => {
    expect(printInfoProblem(info, 7, today)).toBeUndefined();
  });

  it('tells what is missing, first the date', () => {
    expect(printInfoProblem({ ...info, date: '' }, 7, today)).toBe('date');
    expect(printInfoProblem({ ...info, date: '2026-12-12' }, 7, today)).toBe('early');
    expect(printInfoProblem({ ...info, date: '2027-12-07' }, 7, today)).toBe('late');
    expect(printInfoProblem({ ...info, name: '  ' }, 7, today)).toBe('name');
    expect(printInfoProblem({ ...info, phone: '' }, 7, today)).toBe('phone');
  });
});

describe('printSettingsProblem', () => {
  it('needs the responsible when printing is on', () => {
    expect(printSettingsProblem({ price: null, days: 7, email: '' })).toBeUndefined();
    expect(printSettingsProblem({ price: 70, days: 7, email: '' })).toBe('email');
    expect(printSettingsProblem({ price: 70, days: 7, email: 'karta@example.com' })).toBeUndefined();
    expect(validPrintEmail('a b@example.com')).toBe(false);
  });
});
