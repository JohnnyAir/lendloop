import { describe, expect, test } from 'vitest';
import { toErrorCode } from './errors.ts';
import { AS_OF, RANGES } from './boundaries.fixtures.ts';
import {
  CANCEL_REASONS,
  DECLINE_REASONS,
  REQUEST_STATUSES,
  canTransition,
  deriveAvailability,
  effectiveEndDate,
  isOverdue,
  notificationKey,
  reminderKey,
  selectRecipient,
  transition,
  type Loan,
  type RequestChange,
  type RequestEvent,
  type RequestState,
  type RequestStatus,
} from './requests.ts';
import { doRangesOverlap, type DateRange } from './time.ts';

const AT = 1_800_000_000_000;
const APPROVED_AT = 1_700_000_000_000;

const stateFor = (status: RequestStatus): RequestState => {
  switch (status) {
    case 'pending':
      return { status: 'pending' };
    case 'approved':
      return { status: 'approved', approvedAt: APPROVED_AT };
    case 'declined':
      return { status: 'declined', declinedAt: APPROVED_AT, reason: 'owner' };
    case 'cancelled':
      return { status: 'cancelled', cancelledAt: APPROVED_AT, reason: 'borrower' };
    case 'returned':
      return { status: 'returned', approvedAt: APPROVED_AT, returnedAt: AT };
  }
};

/** Every change a caller could ask for, including reasons paired with the wrong status. */
const ALL_REASONS = [undefined, ...DECLINE_REASONS, ...CANCEL_REASONS] as const;
const ALL_CHANGES = (['approved', 'declined', 'cancelled', 'returned'] as const).flatMap((to) =>
  ALL_REASONS.map((reason) => ({ status: to, reason }) as unknown as RequestChange),
);

/** The transition table, written out by hand from the plan. */
const ALLOWED = new Set([
  'pending→approved',
  'pending→declined:owner',
  'pending→declined:overlap',
  'pending→cancelled:borrower',
  'pending→cancelled:listing_removed',
  'pending→cancelled:expired',
  'approved→cancelled:listing_removed',
  'approved→returned',
]);

const describeChange = (from: RequestStatus, change: RequestChange) => {
  const reason = 'reason' in change ? change.reason : undefined;
  return reason === undefined ? `${from}→${change.status}` : `${from}→${change.status}:${reason}`;
};

const COMBINATIONS = REQUEST_STATUSES.flatMap((from) =>
  ALL_CHANGES.map((change) => [describeChange(from, change), from, change] as const),
);

describe('canTransition', () => {
  test('given every (from, to, reason) combination, should allow exactly the table rows', () => {
    const actual = COMBINATIONS.filter(([, from, change]) => canTransition(from, change))
      .map(([label]) => label)
      .toSorted();
    const expected = [...ALLOWED].toSorted();

    expect(actual).toEqual(expected);
  });
});

describe('transition', () => {
  test.each(COMBINATIONS.filter(([label]) => !ALLOWED.has(label)))(
    'given %s, should throw CONFLICT',
    (_label, from, change) => {
      const actual = toErrorCode(catchError(() => transition(stateFor(from), change, AT)));
      const expected = 'CONFLICT';

      expect(actual).toEqual(expected);
    },
  );

  test.each([
    ['pending', { status: 'approved' }, { status: 'approved', approvedAt: AT }],
    [
      'pending',
      { status: 'declined', reason: 'overlap' },
      { status: 'declined', declinedAt: AT, reason: 'overlap' },
    ],
    [
      'pending',
      { status: 'cancelled', reason: 'expired' },
      { status: 'cancelled', cancelledAt: AT, reason: 'expired' },
    ],
    [
      'approved',
      { status: 'cancelled', reason: 'listing_removed' },
      { status: 'cancelled', cancelledAt: AT, reason: 'listing_removed' },
    ],
    [
      'approved',
      { status: 'returned' },
      { status: 'returned', approvedAt: APPROVED_AT, returnedAt: AT },
    ],
  ] as const)('given %s and %j, should return %j', (from, change, expected) => {
    const actual = transition(stateFor(from), change, AT);

    expect(actual).toEqual(expected);
  });
});

const catchError = (run: () => unknown): unknown => {
  try {
    run();
    return undefined;
  } catch (error) {
    return error;
  }
};

const EVENTS: readonly (readonly [RequestEvent, 'owner' | 'borrower', string])[] = [
  [{ status: 'pending' }, 'owner', 'notify:r1:pending'],
  [{ status: 'approved' }, 'borrower', 'notify:r1:approved'],
  [{ status: 'declined', reason: 'owner' }, 'borrower', 'notify:r1:declined:owner'],
  [{ status: 'declined', reason: 'overlap' }, 'borrower', 'notify:r1:declined:overlap'],
  [{ status: 'cancelled', reason: 'borrower' }, 'owner', 'notify:r1:cancelled:borrower'],
  [
    { status: 'cancelled', reason: 'listing_removed' },
    'borrower',
    'notify:r1:cancelled:listing_removed',
  ],
  [{ status: 'cancelled', reason: 'expired' }, 'borrower', 'notify:r1:cancelled:expired'],
  [{ status: 'returned' }, 'borrower', 'notify:r1:returned'],
];

describe('selectRecipient', () => {
  test.each(EVENTS)('given %j, should notify the %s', (event, expected) => {
    const actual = selectRecipient(event);

    expect(actual).toEqual(expected);
  });
});

describe('notificationKey', () => {
  test.each(EVENTS)('given %j, should build its key', (event, _recipient, expected) => {
    const actual = notificationKey({ requestId: 'r1', event });

    expect(actual).toEqual(expected);
  });

  test('given every event, should build distinct keys with no undefined segment', () => {
    const keys = EVENTS.map(([event]) => notificationKey({ requestId: 'r1', event }));

    const actual = {
      distinct: new Set(keys).size,
      withUndefined: keys.filter((key) => key.includes('undefined')),
    };
    const expected = { distinct: EVENTS.length, withUndefined: [] };

    expect(actual).toEqual(expected);
  });
});

describe('reminderKey', () => {
  test('given a request and a date, should key the reminder by both', () => {
    const actual = reminderKey({ requestId: 'r1', date: AS_OF });
    const expected = 'reminder:r1:2027-01-10';

    expect(actual).toEqual(expected);
  });
});

const createLoan = (range: DateRange, status: RequestStatus = 'approved'): Loan => ({
  ...range,
  state: stateFor(status),
});

describe('isOverdue', () => {
  test.each([
    ['an approved loan that ended yesterday', createLoan(RANGES.endedYesterday), true],
    ['an approved loan due today', createLoan(RANGES.endsToday), false],
    ['an approved loan that starts today', createLoan(RANGES.startsToday), false],
    ['a returned loan that ended yesterday', createLoan(RANGES.endedYesterday, 'returned'), false],
    ['a pending request that ended yesterday', createLoan(RANGES.endedYesterday, 'pending'), false],
  ])('given %s, should return %s', (_label, loan, expected) => {
    const actual = isOverdue({ loan, asOf: AS_OF });

    expect(actual).toEqual(expected);
  });
});

describe('effectiveEndDate', () => {
  test.each([
    ['a loan that ended yesterday', RANGES.endedYesterday, '2027-01-10'],
    ['a loan due today', RANGES.endsToday, '2027-01-10'],
    ['a loan that ends later', RANGES.startsTomorrow, '2027-01-13'],
  ])('given %s, should return %s', (_label, loan, expected) => {
    const actual = effectiveEndDate({ loan, asOf: AS_OF });

    expect(actual).toEqual(expected);
  });

  test('given an unreturned overdue loan, should block a new range that starts today', () => {
    const loan = RANGES.endedYesterday;
    const blocked = { startDate: loan.startDate, endDate: effectiveEndDate({ loan, asOf: AS_OF }) };

    const actual = doRangesOverlap(blocked, RANGES.startsToday);
    const expected = true;

    expect(actual).toEqual(expected);
  });
});

describe('deriveAvailability', () => {
  const listed = { status: 'listed' } as const;

  test.each([
    ['a listed tool with no loans', listed, [], 'available'],
    [
      'a removed tool on loan',
      { status: 'removed' } as const,
      [createLoan(RANGES.startsToday)],
      'removed',
    ],
    [
      'an approved loan that ended yesterday',
      listed,
      [createLoan(RANGES.endedYesterday)],
      'overdue',
    ],
    ['an approved loan due today', listed, [createLoan(RANGES.endsToday)], 'on_loan'],
    ['an approved loan starting today', listed, [createLoan(RANGES.startsToday)], 'on_loan'],
    ['an approved single-day loan today', listed, [createLoan(RANGES.todayOnly)], 'on_loan'],
    [
      'an approved loan starting tomorrow',
      listed,
      [createLoan(RANGES.startsTomorrow)],
      'available',
    ],
    [
      'a returned loan that ended yesterday',
      listed,
      [createLoan(RANGES.endedYesterday, 'returned')],
      'available',
    ],
    [
      'a pending request covering today',
      listed,
      [createLoan(RANGES.spansToday, 'pending')],
      'available',
    ],
    [
      'an overdue loan and a later one',
      listed,
      [createLoan(RANGES.startsTomorrow), createLoan(RANGES.endedYesterday)],
      'overdue',
    ],
  ] as const)('given %s, should return %s', (_label, listing, loans, expected) => {
    const actual = deriveAvailability({ listing, loans, asOf: AS_OF });

    expect(actual).toEqual(expected);
  });
});
