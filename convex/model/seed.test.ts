import { describe, expect, test } from 'vitest';
import { checkSeedPlan, type SeedPlan } from './seed.ts';

const PLAN: SeedPlan = {
  users: [
    { firstName: 'Ada', email: 'ada.1@example.test' },
    { firstName: 'Bola', email: 'bola.2@example.test' },
    { firstName: 'Chi', email: 'chi.3@example.test' },
  ],
  tools: [
    {
      ownerIndex: 0,
      name: 'Cordless drill',
      category: 'power_tools',
      condition: 'good',
      description: 'Two batteries.',
    },
  ],
  requests: [
    {
      toolIndex: 0,
      borrowerIndex: 1,
      startDate: '2027-01-10',
      endDate: '2027-01-12',
      status: 'approved',
    },
  ],
};

const [TOOL] = PLAN.tools;
const [REQUEST] = PLAN.requests;
if (TOOL === undefined || REQUEST === undefined) throw new Error('Fixture is incomplete');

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
      ['duplicate email ada.1@example.test'],
    ],
    [
      'an unknown category',
      { ...PLAN, tools: [{ ...TOOL, category: 'weapons' }] },
      ['tools[0]: unknown category'],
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
      'a missing tool',
      { ...PLAN, requests: [{ ...REQUEST, toolIndex: 5 }] },
      ['requests[0]: unknown tool'],
    ],
  ])('given %s, should report it', (_label, plan, expected) => {
    const actual = checkSeedPlan(plan);

    expect(actual).toEqual(expected);
  });
});
