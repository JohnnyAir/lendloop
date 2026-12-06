import { describe, expect, test } from 'vitest';
import type { IsoDate } from './time.ts';
import {
  checkSeedPlan,
  toSeedState,
  toSeedTokenIdentifier,
  type SeedPlan,
  type SeedRequest,
  type SeedTool,
} from './seed.ts';

const TOOL: SeedTool = {
  ownerIndex: 0,
  name: 'Cordless drill',
  category: 'power_tools',
  condition: 'good',
  description: 'Two batteries.',
};

const REQUEST: SeedRequest = {
  toolIndex: 0,
  borrowerIndex: 1,
  startDate: '2027-01-10',
  endDate: '2027-01-12',
  status: 'approved',
};

const PLAN: SeedPlan = {
  users: [
    { firstName: 'Ada', email: 'ada.1@example.test' },
    { firstName: 'Bola', email: 'bola.2@example.test' },
    { firstName: 'Chi', email: 'chi.3@example.test' },
  ],
  tools: [TOOL],
  requests: [REQUEST],
};

describe('checkSeedPlan', () => {
  test('given a valid plan, should find no problems', () => {
    const actual = checkSeedPlan(PLAN);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test.each([
    [
      'a routable email',
      { ...PLAN, users: [{ firstName: 'Ada', email: 'ada@gmail.com' }, ...PLAN.users.slice(1)] },
      ['users[0]: email must be an @example.test address'],
    ],
    [
      'a duplicate email',
      { ...PLAN, users: [...PLAN.users, { firstName: 'Ada', email: 'ADA.1@example.test' }] },
      ['users[3]: duplicate email'],
    ],
    [
      'a tool with no name',
      { ...PLAN, tools: [{ ...TOOL, name: ' ' }] },
      ['tools[0]: invalid name'],
    ],
    [
      'an owner borrowing their own tool',
      { ...PLAN, requests: [{ ...REQUEST, borrowerIndex: 0 }] },
      ['requests[0]: owner cannot borrow'],
    ],
    [
      'two approved loans on one tool',
      { ...PLAN, requests: [REQUEST, { ...REQUEST, borrowerIndex: 2 }] },
      ['tools[0]: more than one approved loan'],
    ],
    [
      'two open requests from one borrower for one tool',
      { ...PLAN, requests: [REQUEST, { ...REQUEST, status: 'pending' as const }] },
      ['requests 0:1: more than one open request'],
    ],
    [
      'an end date before the start date',
      { ...PLAN, requests: [{ ...REQUEST, endDate: '2027-01-09' }] },
      ['requests[0]: invalid dates'],
    ],
    [
      'a loan longer than 30 days',
      { ...PLAN, requests: [{ ...REQUEST, endDate: '2027-02-09' }] },
      ['requests[0]: invalid dates'],
    ],
    [
      'a missing tool',
      { ...PLAN, requests: [{ ...REQUEST, toolIndex: 5 }] },
      ['requests[0]: unknown tool'],
    ],
  ])('given %s, should report it', (_label, plan, expected) => {
    const actual = checkSeedPlan(plan);

    expect(actual).toEqual(expected);
  });
});

describe('toSeedTokenIdentifier', () => {
  test('given an email, should prefix its normalised form with seed|', () => {
    const actual = toSeedTokenIdentifier('Ada.1@Example.test');
    const expected = 'seed|ada.1@example.test';

    expect(actual).toEqual(expected);
  });
});

describe('toSeedState', () => {
  const NOW = Date.parse('2027-01-20T12:00:00Z');
  const dates = (startDate: string, endDate: string) => ({
    startDate: startDate as IsoDate,
    endDate: endDate as IsoDate,
  });

  test.each([
    ['pending', dates('2027-01-25', '2027-01-27'), { status: 'pending' }],
    [
      'approved',
      dates('2027-01-10', '2027-01-12'),
      { status: 'approved', approvedAt: Date.parse('2027-01-08T00:00:00Z') },
    ],
    ['approved', dates('2027-01-23', '2027-01-25'), { status: 'approved', approvedAt: NOW }],
    [
      'declined',
      dates('2027-02-01', '2027-02-02'),
      { status: 'declined', declinedAt: NOW, reason: 'owner' },
    ],
    [
      'returned',
      dates('2026-12-20', '2026-12-23'),
      {
        status: 'returned',
        approvedAt: Date.parse('2026-12-18T00:00:00Z'),
        returnedAt: Date.parse('2026-12-24T00:00:00Z'),
      },
    ],
  ] as const)(
    'given a %s request for %j, should date it like the app would',
    (status, range, expected) => {
      const actual = toSeedState({ status, ...range }, NOW);

      expect(actual).toEqual(expected);
    },
  );
});
