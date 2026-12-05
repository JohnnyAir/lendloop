import type { DateRange, IsoDate } from './time.ts';

/**
 * Date boundaries shared by the availability, overdue and overlap tests, so the three rules
 * are checked against the same edges.
 */
export const AS_OF = '2027-01-10' as IsoDate;

const range = (startDate: string, endDate: string): DateRange => ({
  startDate: startDate as IsoDate,
  endDate: endDate as IsoDate,
});

export const RANGES = {
  endedYesterday: range('2027-01-05', '2027-01-09'),
  endsToday: range('2027-01-05', '2027-01-10'),
  startsToday: range('2027-01-10', '2027-01-12'),
  startsTomorrow: range('2027-01-11', '2027-01-13'),
  todayOnly: range('2027-01-10', '2027-01-10'),
  tomorrowOnly: range('2027-01-11', '2027-01-11'),
  spansToday: range('2027-01-08', '2027-01-14'),
} as const;
