import { describe, expect, test } from 'vitest';
import { addDays, BOOKING_HORIZON_DAYS, LOAN_MAX_DAYS, type IsoDate } from '@/convex/model/time';
import { REQUEST_NOTE_MAX } from '@/convex/model/validators';
import { BOOKED_MESSAGE, validateRequestForm } from './request-form';

const asOf = '2027-01-10' as IsoDate;

describe('validateRequestForm', () => {
  test('given free dates and a padded note, should return the dates and the trimmed note', () => {
    const actual = validateRequestForm(
      { startDate: '2027-01-11', endDate: '2027-01-12', note: '  For a shelf ' },
      { asOf },
    );
    const expected = {
      ok: true,
      fields: { startDate: '2027-01-11', endDate: '2027-01-12', note: 'For a shelf' },
    };

    expect(actual).toEqual(expected);
  });

  test('given a blank note, should leave the note out', () => {
    const actual = validateRequestForm(
      { startDate: '2027-01-10', endDate: '2027-01-10', note: '   ' },
      { asOf },
    );
    const expected = { ok: true, fields: { startDate: '2027-01-10', endDate: '2027-01-10' } };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['no dates', '', '', '', { dates: 'Choose a start and an end date.' }],
    [
      'an end before the start',
      '2027-01-12',
      '2027-01-11',
      '',
      { dates: 'The end date must be on or after the start date.' },
    ],
    [
      'a start yesterday',
      '2027-01-09',
      '2027-01-11',
      '',
      { dates: 'The start date cannot be in the past.' },
    ],
    [
      'a start past the booking horizon',
      addDays(asOf, BOOKING_HORIZON_DAYS + 1),
      addDays(asOf, BOOKING_HORIZON_DAYS + 1),
      '',
      { dates: `Loans can start up to ${String(BOOKING_HORIZON_DAYS)} days ahead.` },
    ],
    [
      'a loan one day too long',
      asOf,
      addDays(asOf, LOAN_MAX_DAYS),
      '',
      { dates: `Loans can last up to ${String(LOAN_MAX_DAYS)} days.` },
    ],
    [
      'a note one character too long',
      asOf,
      asOf,
      'x'.repeat(REQUEST_NOTE_MAX + 1),
      { note: `Use at most ${String(REQUEST_NOTE_MAX)} characters.` },
    ],
    [
      'a note with a line break',
      asOf,
      asOf,
      'a\nb',
      { note: 'Remove line breaks and special characters.' },
    ],
  ])('given %s, should report %j', (_label, startDate, endDate, note, expected) => {
    const result = validateRequestForm({ startDate, endDate, note }, { asOf });

    // toEqual treats a key holding undefined as absent, so only the reported errors count.
    const actual = result.ok ? undefined : result.errors;

    expect(actual).toEqual(expected);
  });

  test.each([
    ['ending on the first booked day', '2027-01-12', '2027-01-15', { dates: BOOKED_MESSAGE }],
    ['starting on the last booked day', '2027-01-18', '2027-01-19', { dates: BOOKED_MESSAGE }],
    ['inside a booking', '2027-01-16', '2027-01-16', { dates: BOOKED_MESSAGE }],
  ])('given dates %s, should report the overlap', (_label, startDate, endDate, expected) => {
    const booked = [{ startDate: '2027-01-15' as IsoDate, endDate: '2027-01-18' as IsoDate }];
    const result = validateRequestForm({ startDate, endDate, note: '' }, { asOf, booked });

    const actual = result.ok ? undefined : result.errors;

    expect(actual).toEqual(expected);
  });

  test('given dates next to a booking on both sides, should accept them', () => {
    const booked = [
      { startDate: '2027-01-11' as IsoDate, endDate: '2027-01-12' as IsoDate },
      { startDate: '2027-01-15' as IsoDate, endDate: '2027-01-18' as IsoDate },
    ];

    const actual = validateRequestForm(
      { startDate: '2027-01-13', endDate: '2027-01-14', note: '' },
      { asOf, booked },
    );
    const expected = { ok: true, fields: { startDate: '2027-01-13', endDate: '2027-01-14' } };

    expect(actual).toEqual(expected);
  });
});
