import { describe, expect, test } from 'vitest';
import {
  LEASE_MS,
  claimDelivery,
  completeDelivery,
  failDelivery,
  nextRetryDelay,
  type Delivery,
} from './delivery.ts';

const NOW = 1_800_000_000_000;

const queued: Delivery = { status: 'queued', attempts: 0 };
const liveClaim: Delivery = { status: 'claimed', attempts: 1, leaseUntil: NOW + 1 };
const expiredClaim: Delivery = { status: 'claimed', attempts: 1, leaseUntil: NOW };
const delivered: Delivery = { status: 'delivered', attempts: 1, deliveredAt: NOW - 10 };
const failed: Delivery = {
  status: 'failed',
  attempts: 5,
  failedAt: NOW - 10,
  errorCode: 'http_5xx',
};

describe('claimDelivery', () => {
  test.each([
    [
      'a queued delivery',
      queued,
      {
        decision: 'proceed',
        delivery: { status: 'claimed', attempts: 1, leaseUntil: NOW + 900_000 },
      },
    ],
    [
      'an expired claim',
      expiredClaim,
      {
        decision: 'proceed',
        delivery: { status: 'claimed', attempts: 2, leaseUntil: NOW + 900_000 },
      },
    ],
    ['a live claim', liveClaim, { decision: 'busy' }],
    ['a delivered delivery', delivered, { decision: 'skip' }],
    ['a failed delivery', failed, { decision: 'skip' }],
  ])('given %s, should return %j', (_label, delivery, expected) => {
    const actual = claimDelivery(delivery, NOW);

    expect(actual).toEqual(expected);
  });

  test('given the lease length, should be fifteen minutes', () => {
    const actual = LEASE_MS;
    const expected = 900_000;

    expect(actual).toEqual(expected);
  });
});

describe('completeDelivery', () => {
  test.each([
    [
      'a live claim',
      liveClaim,
      { outcome: 'delivered', delivery: { status: 'delivered', attempts: 1, deliveredAt: NOW } },
    ],
    [
      'an expired claim',
      expiredClaim,
      { outcome: 'delivered', delivery: { status: 'delivered', attempts: 1, deliveredAt: NOW } },
    ],
    [
      'a failed delivery',
      failed,
      { outcome: 'delivered', delivery: { status: 'delivered', attempts: 5, deliveredAt: NOW } },
    ],
    ['a delivered delivery', delivered, { outcome: 'already_delivered' }],
    ['an unclaimed delivery', queued, { outcome: 'not_claimed' }],
  ])('given %s, should return %j', (_label, delivery, expected) => {
    const actual = completeDelivery(delivery, NOW);

    expect(actual).toEqual(expected);
  });
});

describe('failDelivery', () => {
  test.each([
    [
      'a queued delivery',
      queued,
      {
        outcome: 'failed',
        delivery: { status: 'failed', attempts: 0, failedAt: NOW, errorCode: 'network_error' },
      },
    ],
    [
      'an expired claim',
      expiredClaim,
      {
        outcome: 'failed',
        delivery: { status: 'failed', attempts: 1, failedAt: NOW, errorCode: 'network_error' },
      },
    ],
    ['a live claim', liveClaim, { outcome: 'lease_live', leaseUntil: NOW + 1 }],
    ['a delivered delivery', delivered, { outcome: 'unchanged' }],
    ['a failed delivery', failed, { outcome: 'unchanged' }],
  ])('given %s, should return %j', (_label, delivery, expected) => {
    const actual = failDelivery(delivery, { now: NOW, errorCode: 'network_error' });

    expect(actual).toEqual(expected);
  });
});

describe('nextRetryDelay', () => {
  test.each([
    [1, { action: 'retry', delayMs: 60_000 }],
    [2, { action: 'retry', delayMs: 300_000 }],
    [3, { action: 'retry', delayMs: 900_000 }],
    [4, { action: 'retry', delayMs: 1_800_000 }],
    [5, { action: 'give_up' }],
    [0, { action: 'give_up' }],
    [1.5, { action: 'give_up' }],
    [Number.NaN, { action: 'give_up' }],
  ])('given failed attempt %s, should return %j', (attempt, expected) => {
    const actual = nextRetryDelay(attempt);

    expect(actual).toEqual(expected);
  });
});
