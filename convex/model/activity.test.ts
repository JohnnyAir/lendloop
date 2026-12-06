import { describe, expect, test } from 'vitest';
import { activityTime, toActivity, toActivityOutcome, type ActivityDelivery } from './activity.ts';

const CREATED = 1_000;

describe('toActivity', () => {
  test('given a notification row, should name its recipient and keep only the latest step time', () => {
    const actual = toActivity({
      _id: 'event_1',
      _creationTime: CREATED,
      notice: { kind: 'request_notification', event: { status: 'pending' } },
      delivery: { status: 'delivered', attempts: 2, deliveredAt: 5_000 },
    });
    const expected = {
      activityId: 'event_1',
      notice: { kind: 'request_notification', event: { status: 'pending' }, recipient: 'owner' },
      delivery: { status: 'delivered', at: 5_000 },
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    [
      { status: 'queued', attempts: 0 },
      { status: 'queued', at: CREATED },
    ],
    [
      { status: 'claimed', attempts: 1, leaseUntil: 9_000 },
      { status: 'claimed', at: CREATED, leaseUntil: 9_000 },
    ],
    [
      { status: 'failed', attempts: 5, failedAt: 7_000, errorCode: 'http_5xx' },
      { status: 'failed', at: 7_000 },
    ],
  ] as const)(
    'given a reminder %j, should show %j without attempts or error code',
    (delivery, expected) => {
      const actual = toActivity({
        _id: 'event_1',
        _creationTime: CREATED,
        notice: { kind: 'overdue_reminder', date: '2027-01-10' },
        delivery,
      }).delivery;

      expect(actual).toEqual(expected);
    },
  );
});

describe('toActivityOutcome', () => {
  test.each([
    [{ status: 'queued', at: 1 }, 'queued'],
    [{ status: 'claimed', at: 1, leaseUntil: 101 }, 'sending'],
    [{ status: 'claimed', at: 1, leaseUntil: 100 }, 'unconfirmed'],
    [{ status: 'delivered', at: 1 }, 'sent'],
    [{ status: 'failed', at: 1 }, 'failed'],
  ] as const)('given %j at 100, should be %s', (delivery: ActivityDelivery, expected) => {
    const actual = toActivityOutcome(delivery, { now: 100 });

    expect(actual).toEqual(expected);
  });
});

describe('activityTime', () => {
  test.each([
    [{ status: 'claimed', at: 1, leaseUntil: 50 }, 50],
    [{ status: 'claimed', at: 1, leaseUntil: 150 }, 1],
    [{ status: 'delivered', at: 7 }, 7],
  ] as const)('given %j at 100, should date it %d', (delivery: ActivityDelivery, expected) => {
    const actual = activityTime(delivery, { now: 100 });

    expect(actual).toEqual(expected);
  });
});
