import { describe, expect, test } from 'vitest';
import { formatDate, formatDateRange } from './dates';

describe('formatDate', () => {
  test('given a calendar date, should show the same day in any time zone', () => {
    const actual = formatDate('2027-01-01');
    const expected = '1 Jan 2027';

    expect(actual).toEqual(expected);
  });

  test('given text that is not a date, should show it unchanged', () => {
    const actual = formatDate('soon');
    const expected = 'soon';

    expect(actual).toEqual(expected);
  });
});

describe('formatDateRange', () => {
  test('given a range of several days, should show both ends', () => {
    const actual = formatDateRange({ startDate: '2027-01-12', endDate: '2027-01-14' });
    const expected = '12 Jan 2027 – 14 Jan 2027';

    expect(actual).toEqual(expected);
  });

  test('given a one-day range, should show the date once', () => {
    const actual = formatDateRange({ startDate: '2027-01-12', endDate: '2027-01-12' });
    const expected = '12 Jan 2027';

    expect(actual).toEqual(expected);
  });
});
