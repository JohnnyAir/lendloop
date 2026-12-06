import { describe, expect, test } from 'vitest';
import {
  checkSeedPlan,
  SEED_EMAIL_DOMAIN,
  type SeedRequestStatus,
} from '../../convex/model/seed.ts';
import type { IsoDate } from '../../convex/model/time.ts';
import { generateSeedPlan } from './generate.ts';

const OPTIONS = { seed: 42, users: 24, today: '2026-12-06' as IsoDate };

describe('generateSeedPlan', () => {
  test('given the same seed and date, should generate the same plan', () => {
    const actual = generateSeedPlan(OPTIONS);
    const expected = generateSeedPlan(OPTIONS);

    expect(actual).toEqual(expected);
  });

  test.each([1, 7, 42, 2026])('given seed %i, should pass every seed plan check', (seed) => {
    const actual = checkSeedPlan(generateSeedPlan({ ...OPTIONS, seed }));
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test('given 24 users, should give every user tools and only non-routable emails', () => {
    const plan = generateSeedPlan(OPTIONS);

    const actual = {
      users: plan.users.length,
      everyoneLends: plan.users.every((_, index) =>
        plan.tools.some(({ ownerIndex }) => ownerIndex === index),
      ),
      safeEmails: plan.users.every(({ email }) => email.endsWith(`@${SEED_EMAIL_DOMAIN}`)),
    };
    const expected = { users: 24, everyoneLends: true, safeEmails: true };

    expect(actual).toEqual(expected);
  });

  test.each([1, 7, 42, 2026])(
    'given seed %i and only 5 users, should include an overdue loan, a current loan and every other state',
    (seed) => {
      const { requests } = generateSeedPlan({ ...OPTIONS, seed, users: 5 });
      const { today } = OPTIONS;
      const has = (status: SeedRequestStatus) =>
        requests.some((request) => request.status === status);

      const actual = {
        overdue: requests.some(({ status, endDate }) => status === 'approved' && endDate < today),
        current: requests.some(
          ({ status, startDate, endDate }) =>
            status === 'approved' && startDate <= today && today <= endDate,
        ),
        returned: has('returned'),
        pending: has('pending'),
        declined: has('declined'),
      };
      const expected = {
        overdue: true,
        current: true,
        returned: true,
        pending: true,
        declined: true,
      };

      expect(actual).toEqual(expected);
    },
  );

  test('given 200 seeds, should always give the second tool a current loan', () => {
    const { today } = OPTIONS;

    const actual = Array.from({ length: 200 }, (_, seed) =>
      generateSeedPlan({ ...OPTIONS, seed, users: 5 }).requests.some(
        ({ toolIndex, status, startDate, endDate }) =>
          toolIndex === 1 && status === 'approved' && startDate <= today && today <= endDate,
      ),
    ).every(Boolean);
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given 100 users, should fit the plan in one 128 KiB command-line argument', () => {
    const actual = JSON.stringify(generateSeedPlan({ ...OPTIONS, users: 100 })).length < 120_000;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given pending requests, should date them after today so they do not expire at once', () => {
    const pending = generateSeedPlan(OPTIONS).requests.filter(({ status }) => status === 'pending');

    const actual = pending.every(({ startDate }) => startDate > OPTIONS.today);
    const expected = true;

    expect(actual).toEqual(expected);
  });
});
