import { describe, expect, test } from 'vitest';
import { RANGES } from './boundaries.fixtures.ts';
import {
  addDays,
  countLoanDays,
  daysBetween,
  doRangesOverlap,
  parseIsoDate,
  parseLoanRange,
  toLocalDate,
  type IsoDate,
} from './time.ts';

const date = (value: string) => value as IsoDate;

describe('parseIsoDate', () => {
  test.each([
    ['a valid date', '2027-02-28', '2027-02-28'],
    ['a leap day', '2028-02-29', '2028-02-29'],
    ['a day that does not exist', '2027-02-30', null],
    ['a leap day in a common year', '2027-02-29', null],
    ['month 13', '2027-13-01', null],
    ['day 0', '2027-01-00', null],
    ['an unpadded date', '2027-1-5', null],
    ['a timestamp', '2027-01-05T00:00:00Z', null],
    ['an empty string', '', null],
  ])('given %s, should return %s', (_label, value, expected) => {
    const actual = parseIsoDate(value);

    expect(actual).toEqual(expected);
  });
});

describe('toLocalDate', () => {
  // Europe/London is UTC+0 in January and UTC+1 in July.
  test.each([
    ['one minute before UTC midnight in winter', '2027-01-10T23:59:00Z', '2027-01-10'],
    ['UTC midnight in winter', '2027-01-11T00:00:00Z', '2027-01-11'],
    ['one minute before local midnight in summer', '2027-07-10T22:59:00Z', '2027-07-10'],
    ['local midnight in summer, still the previous UTC day', '2027-07-10T23:00:00Z', '2027-07-11'],
    ['one minute before UTC midnight in summer', '2027-07-10T23:59:00Z', '2027-07-11'],
  ])('given %s, should return %s', (_label, instant, expected) => {
    const actual = toLocalDate(Date.parse(instant));

    expect(actual).toEqual(expected);
  });
});

describe('addDays', () => {
  test.each([
    ['a day forward across a month end', '2027-01-31', 1, '2027-02-01'],
    ['a day back across a year end', '2027-01-01', -1, '2026-12-31'],
    ['across the spring clock change', '2027-03-27', 2, '2027-03-29'],
  ])('given %s, should return %s', (_label, start, days, expected) => {
    const actual = addDays(date(start), days);

    expect(actual).toEqual(expected);
  });
});

describe('daysBetween', () => {
  test.each([
    ['the same day', '2027-01-10', '2027-01-10', 0],
    ['the next day', '2027-01-10', '2027-01-11', 1],
    ['across a month end', '2027-01-30', '2027-02-02', 3],
    ['across the autumn clock change', '2027-10-30', '2027-11-01', 2],
    ['an earlier day', '2027-01-10', '2027-01-08', -2],
  ])('given %s, should return %s', (_label, from, to, expected) => {
    const actual = daysBetween(date(from), date(to));

    expect(actual).toEqual(expected);
  });
});

describe('countLoanDays', () => {
  test.each([
    ['a single-day loan', RANGES.todayOnly, 1],
    ['a three-day loan', RANGES.startsToday, 3],
    [
      'a loan across the spring clock change',
      { startDate: date('2027-03-27'), endDate: date('2027-03-29') },
      3,
    ],
  ])('given %s, should return %s', (_label, range, expected) => {
    const actual = countLoanDays(range);

    expect(actual).toEqual(expected);
  });
});

describe('doRangesOverlap', () => {
  test.each([
    ['ranges that touch without sharing a day', RANGES.endedYesterday, RANGES.startsToday, false],
    ['ranges that share their edge day', RANGES.endsToday, RANGES.startsToday, true],
    ['a range inside another', RANGES.todayOnly, RANGES.spansToday, true],
    ['a range containing another', RANGES.spansToday, RANGES.startsTomorrow, true],
    ['the same single day', RANGES.todayOnly, RANGES.todayOnly, true],
    ['adjacent single days', RANGES.todayOnly, RANGES.tomorrowOnly, false],
    ['a single day at the start of a range', RANGES.todayOnly, RANGES.startsToday, true],
  ])('given %s, should return %s in both orders', (_label, a, b, expected) => {
    const actual = [doRangesOverlap(a, b), doRangesOverlap(b, a)];

    expect(actual).toEqual([expected, expected]);
  });
});

describe('parseLoanRange', () => {
  const asOf = date('2027-01-10');

  test.each([
    ['a 30-day loan', '2027-01-10', '2027-02-08', 'ok'],
    ['a 29-day loan', '2027-01-10', '2027-02-07', 'ok'],
    ['a single-day loan starting today', '2027-01-10', '2027-01-10', 'ok'],
    ['a 31-day loan', '2027-01-10', '2027-02-09', 'too_long'],
    ['an end before the start', '2027-01-12', '2027-01-11', 'end_before_start'],
    ['a start yesterday', '2027-01-09', '2027-01-12', 'start_in_past'],
    ['a start 90 days ahead', '2027-04-10', '2027-04-10', 'ok'],
    ['a start 91 days ahead', '2027-04-11', '2027-04-11', 'too_far_ahead'],
    ['a date that does not exist', '2027-02-27', '2027-02-30', 'invalid_date'],
    ['a malformed start', 'tomorrow', '2027-01-12', 'invalid_date'],
  ])('given %s, should return %s', (_label, startDate, endDate, expected) => {
    const result = parseLoanRange({ startDate, endDate, asOf });

    const actual = result.ok ? 'ok' : result.reason;

    expect(actual).toEqual(expected);
  });

  test('given a valid range, should return the parsed dates', () => {
    const actual = parseLoanRange({ startDate: '2027-01-11', endDate: '2027-01-12', asOf });
    const expected = {
      ok: true,
      range: { startDate: '2027-01-11', endDate: '2027-01-12' },
    };

    expect(actual).toEqual(expected);
  });
});
