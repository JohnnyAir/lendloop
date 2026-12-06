import { describe, expect, test } from 'vitest';
import { checkSeedPlan, SEED_EMAIL_DOMAIN } from '../../convex/model/seed.ts';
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

  test('given a plan, should include requests in every seeded state', () => {
    const statuses = new Set(generateSeedPlan(OPTIONS).requests.map(({ status }) => status));

    const actual = [...statuses].sort();
    const expected = ['approved', 'declined', 'pending', 'returned'];

    expect(actual).toEqual(expected);
  });

  test('given pending requests, should date them after today so they do not expire at once', () => {
    const pending = generateSeedPlan(OPTIONS).requests.filter(({ status }) => status === 'pending');

    const actual = pending.every(({ startDate }) => startDate > OPTIONS.today);
    const expected = true;

    expect(actual).toEqual(expected);
  });
});
