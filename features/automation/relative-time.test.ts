import { describe, expect, test } from 'vitest';
import { formatRelativeTime, formatTimestamp } from './relative-time';

const NOW = Date.parse('2027-01-10T12:00:00Z');
const MINUTE = 60_000;
const DAY = 86_400_000;

describe('formatRelativeTime', () => {
  test.each([
    ['30 seconds ago', NOW - 30_000, 'just now'],
    ['a few seconds ahead (clock skew)', NOW + 5_000, 'just now'],
    ['5 minutes ago', NOW - 5 * MINUTE, '5 minutes ago'],
    ['3 hours ago', NOW - 180 * MINUTE, '3 hours ago'],
    ['1 day ago', NOW - DAY, 'yesterday'],
    ['2 days ago', NOW - 2 * DAY, '2 days ago'],
    ['9 days ago', NOW - 9 * DAY, 'last week'],
    ['40 days ago', NOW - 40 * DAY, 'last month'],
    ['in 10 minutes', NOW + 10 * MINUTE, 'in 10 minutes'],
  ])('given a time %s, should read %s', (_label, at, expected) => {
    const actual = formatRelativeTime(at, { now: NOW });

    expect(actual).toEqual(expected);
  });
});

describe('formatTimestamp', () => {
  test('given a winter instant, should show London time', () => {
    const actual = formatTimestamp(Date.parse('2027-01-10T09:05:00Z'));
    const expected = '10 Jan 2027, 09:05 GMT';

    expect(actual).toEqual(expected);
  });

  test('given a summer instant, should show British Summer Time', () => {
    const actual = formatTimestamp(Date.parse('2027-07-10T09:05:00Z'));
    const expected = '10 Jul 2027, 10:05 BST';

    expect(actual).toEqual(expected);
  });
});
