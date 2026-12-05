import { describe, expect, test } from 'vitest';
import { toErrorCode } from './errors.ts';
import { AS_OF, RANGES } from './boundaries.fixtures.ts';
import {
  CANCEL_REASONS,
  DECLINE_REASONS,
  REQUEST_STATUSES,
  canTransition,
  deriveAvailability,
  blockedRange,
  effectiveEndDate,
  isLoanStatus,
  isOverdue,
  loanPhase,
  doesLoanBlock,
  notificationKey,
  reminderKey,
  selectRecipient,
  transition,
  type Actor,
  type DatedRequest,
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

const ACTORS: readonly Actor[] = ['owner', 'borrower', 'system'];

/** The transition table, written out by hand from the plan, with who may make each change. */
const ALLOWED = new Set([
  'owner: pending→approved',
  'owner: pending→declined:owner',
  'system: pending→declined:overlap',
  'borrower: pending→cancelled:borrower',
  'system: pending→cancelled:listing_removed',
  'system: pending→cancelled:expired',
  'system: approved→cancelled:listing_removed',
  'owner: approved→returned',
]);

const describeChange = (actor: Actor, from: RequestStatus, change: RequestChange) => {
  const reason = 'reason' in change ? change.reason : undefined;
  const to = reason === undefined ? change.status : `${change.status}:${reason}`;
  return `${actor}: ${from}→${to}`;
};

const COMBINATIONS = ACTORS.flatMap((actor) =>
  REQUEST_STATUSES.flatMap((from) =>
    ALL_CHANGES.map(
      (change) => [describeChange(actor, from, change), actor, from, change] as const,
    ),
  ),
);

describe('canTransition', () => {
  test('given every (actor, from, to, reason) combination, should allow exactly the table rows', () => {
    const actual = COMBINATIONS.filter(([, actor, from, change]) =>
      canTransition({ from, change, actor }),
    )
      .map(([label]) => label)
      .toSorted();
    const expected = [...ALLOWED].toSorted();

    expect(actual).toEqual(expected);
  });
});

describe('transition', () => {
  test.each(COMBINATIONS.filter(([label]) => !ALLOWED.has(label)))(
    'given %s, should throw CONFLICT',
    (_label, actor, from, change) => {
      const actual = toErrorCode(
        catchError(() => transition(stateFor(from), { change, actor, now: AT })),
      );
      const expected = 'CONFLICT';

      expect(actual).toEqual(expected);
    },
  );

  test.each([
    ['owner', 'pending', { status: 'approved' }, { status: 'approved', approvedAt: AT }],
    [
      'system',
      'pending',
      { status: 'declined', reason: 'overlap' },
      { status: 'declined', declinedAt: AT, reason: 'overlap' },
    ],
    [
      'system',
      'pending',
      { status: 'cancelled', reason: 'expired' },
      { status: 'cancelled', cancelledAt: AT, reason: 'expired' },
    ],
    [
      'system',
      'approved',
      { status: 'cancelled', reason: 'listing_removed' },
      { status: 'cancelled', cancelledAt: AT, reason: 'listing_removed' },
    ],
    [
      'owner',
      'approved',
      { status: 'returned' },
      { status: 'returned', approvedAt: APPROVED_AT, returnedAt: AT },
    ],
  ] as const)('given %s moving %s with %j, should return %j', (actor, from, change, expected) => {
    const actual = transition(stateFor(from), { change, actor, now: AT });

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

const createRequest = (range: DateRange, status: RequestStatus = 'approved'): DatedRequest => ({
  ...range,
  state: stateFor(status),
});

describe('isOverdue', () => {
  test.each([
    ['an approved loan that ended yesterday', createRequest(RANGES.endedYesterday), true],
    ['an approved loan due today', createRequest(RANGES.endsToday), false],
    ['an approved loan that starts today', createRequest(RANGES.startsToday), false],
    [
      'a returned loan that ended yesterday',
      createRequest(RANGES.endedYesterday, 'returned'),
      false,
    ],
    [
      'a pending request that ended yesterday',
      createRequest(RANGES.endedYesterday, 'pending'),
      false,
    ],
  ])('given %s, should return %s', (_label, request, expected) => {
    const actual = isOverdue({ request, asOf: AS_OF });

    expect(actual).toEqual(expected);
  });
});

describe('isLoanStatus', () => {
  test.each([
    ['approved', true],
    ['returned', true],
    ['pending', false],
    ['', false],
  ])('given %j, should return %s', (value, expected) => {
    const actual = isLoanStatus(value);

    expect(actual).toEqual(expected);
  });
});

describe('loanPhase', () => {
  test.each([
    ['an approved loan that starts tomorrow', createRequest(RANGES.startsTomorrow), 'upcoming'],
    ['an approved loan that starts today', createRequest(RANGES.startsToday), 'on_loan'],
    ['an approved loan due today', createRequest(RANGES.endsToday), 'on_loan'],
    ['an approved loan that ended yesterday', createRequest(RANGES.endedYesterday), 'overdue'],
    [
      'a returned loan that ended yesterday',
      createRequest(RANGES.endedYesterday, 'returned'),
      'returned',
    ],
    ['a pending request', createRequest(RANGES.startsTomorrow, 'pending'), null],
    ['a declined request', createRequest(RANGES.startsTomorrow, 'declined'), null],
    ['a cancelled request', createRequest(RANGES.startsTomorrow, 'cancelled'), null],
  ])('given %s, should return %s', (_label, request, expected) => {
    const actual = loanPhase({ request, asOf: AS_OF });

    expect(actual).toEqual(expected);
  });
});

describe('effectiveEndDate', () => {
  test.each([
    ['a loan that ended yesterday', RANGES.endedYesterday, '2027-01-10'],
    ['a loan due today', RANGES.endsToday, '2027-01-10'],
    ['a loan that ends later', RANGES.startsTomorrow, '2027-01-13'],
  ])('given %s, should return %s', (_label, range, expected) => {
    const actual = effectiveEndDate({ range, asOf: AS_OF });

    expect(actual).toEqual(expected);
  });

  test('given an unreturned overdue loan, should block a new range that starts today', () => {
    const actual = doRangesOverlap(
      blockedRange({ range: RANGES.endedYesterday, asOf: AS_OF }),
      RANGES.startsToday,
    );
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
      [createRequest(RANGES.startsToday)],
      'removed',
    ],
    [
      'an approved loan that ended yesterday',
      listed,
      [createRequest(RANGES.endedYesterday)],
      'overdue',
    ],
    ['an approved loan due today', listed, [createRequest(RANGES.endsToday)], 'on_loan'],
    ['an approved loan starting today', listed, [createRequest(RANGES.startsToday)], 'on_loan'],
    ['an approved loan spanning today', listed, [createRequest(RANGES.spansToday)], 'on_loan'],
    ['an approved single-day loan today', listed, [createRequest(RANGES.todayOnly)], 'on_loan'],
    [
      'an approved loan starting tomorrow',
      listed,
      [createRequest(RANGES.startsTomorrow)],
      'available',
    ],
    [
      'a returned loan that ended yesterday',
      listed,
      [createRequest(RANGES.endedYesterday, 'returned')],
      'available',
    ],
    [
      'a pending request covering today',
      listed,
      [createRequest(RANGES.spansToday, 'pending')],
      'available',
    ],
    [
      'an overdue loan and a later one',
      listed,
      [createRequest(RANGES.startsTomorrow), createRequest(RANGES.endedYesterday)],
      'overdue',
    ],
  ] as const)('given %s, should return %s', (_label, listing, requests, expected) => {
    const actual = deriveAvailability({ listing, requests, asOf: AS_OF });

    expect(actual).toEqual(expected);
  });
});

/** Fixtures whose approved, unreturned loan blocks the tool on AS_OF, written out by hand. */
const BLOCKS_TODAY = new Set([
  'endedYesterday',
  'endsToday',
  'startsToday',
  'todayOnly',
  'spansToday',
]);

describe('deriveAvailability and the approval overlap check', () => {
  test.each(Object.entries(RANGES))(
    'given an approved loan %s, should agree with the hand-written blocking days',
    (name, range) => {
      const today = { startDate: AS_OF, endDate: AS_OF };
      const availability = deriveAvailability({
        listing: { status: 'listed' },
        requests: [createRequest(range)],
        asOf: AS_OF,
      });

      const actual = {
        unavailable: availability !== 'available',
        overlapsToday: doesLoanBlock({ loan: range, range: today, asOf: AS_OF }),
      };
      const expected = {
        unavailable: BLOCKS_TODAY.has(name),
        overlapsToday: BLOCKS_TODAY.has(name),
      };

      expect(actual).toEqual(expected);
    },
  );
});

describe('doesLoanBlock', () => {
  test.each([
    [
      'an overdue loan and a range from tomorrow',
      RANGES.endedYesterday,
      RANGES.startsTomorrow,
      false,
    ],
    ['an overdue loan and a range from today', RANGES.endedYesterday, RANGES.startsToday, true],
    ['a loan due today and a range from tomorrow', RANGES.endsToday, RANGES.tomorrowOnly, false],
    [
      'a future loan and a range ending on its first day',
      RANGES.startsTomorrow,
      RANGES.spansToday,
      true,
    ],
    [
      'a future loan and a range ending the day before',
      RANGES.startsTomorrow,
      RANGES.todayOnly,
      false,
    ],
  ])('given %s, should return %s', (_label, loan, range, expected) => {
    const actual = doesLoanBlock({ loan, range, asOf: AS_OF });

    expect(actual).toEqual(expected);
  });
});
