import { describe, expect, test } from 'vitest';
import type { Activity } from '@/convex/model/activity';
import { toActivityLabel } from './activity-label';

const NOW = 100_000;

const notification = (delivery: Activity['delivery']): Activity => ({
  activityId: 'event_1',
  notice: { kind: 'request_notification', event: { status: 'pending' }, recipient: 'owner' },
  delivery,
});

const reminder = (delivery: Activity['delivery']): Activity => ({
  activityId: 'event_1',
  notice: { kind: 'overdue_reminder', date: '2027-01-10' },
  delivery,
});

const lenderNotice = (
  notice: Extract<Activity['notice'], { kind: 'listing_removed' | 'trusted_lender_changed' }>,
  delivery: Activity['delivery'],
): Activity => ({ activityId: 'event_1', notice, delivery });

describe('toActivityLabel', () => {
  test.each([
    [
      'a delivered notification',
      notification({ status: 'delivered', at: 5 }),
      { text: 'Lender notified of the new request', tone: 'normal', at: 5 },
    ],
    [
      'a queued notification',
      notification({ status: 'queued', at: 3 }),
      { text: 'Notifying the lender of the new request', tone: 'pending', at: 3 },
    ],
    [
      'a failed notification',
      notification({ status: 'failed', at: 7 }),
      { text: 'Lender notification failed', tone: 'error', at: 7 },
    ],
    [
      'a sent reminder',
      reminder({ status: 'delivered', at: 9 }),
      { text: 'Reminder sent', tone: 'normal', at: 9 },
    ],
    [
      'a reminder whose lease is still live',
      reminder({ status: 'claimed', at: 2, leaseUntil: NOW + 1 }),
      { text: 'Sending reminder', tone: 'pending', at: 2 },
    ],
    [
      'a reminder whose lease ended unconfirmed',
      reminder({ status: 'claimed', at: 2, leaseUntil: NOW - 1 }),
      { text: 'Reminder not confirmed', tone: 'warning', at: NOW - 1 },
    ],
    [
      'a failed reminder',
      reminder({ status: 'failed', at: 4 }),
      { text: 'Reminder failed', tone: 'error', at: 4 },
    ],
    [
      'a sent listing removal notice',
      lenderNotice({ kind: 'listing_removed' }, { status: 'delivered', at: 6 }),
      { text: 'Lender notified of the listing removal', tone: 'normal', at: 6 },
    ],
    [
      'a failed listing removal notice',
      lenderNotice({ kind: 'listing_removed' }, { status: 'failed', at: 6 }),
      { text: 'Lender notification failed', tone: 'error', at: 6 },
    ],
    [
      'a sent Trusted Lender mark notice',
      lenderNotice(
        { kind: 'trusted_lender_changed', trusted: true },
        { status: 'delivered', at: 8 },
      ),
      { text: 'Lender notified of the Trusted Lender mark', tone: 'normal', at: 8 },
    ],
    [
      'a queued Trusted Lender unmark notice',
      lenderNotice({ kind: 'trusted_lender_changed', trusted: false }, { status: 'queued', at: 8 }),
      { text: 'Notifying the lender of the removed Trusted Lender mark', tone: 'pending', at: 8 },
    ],
  ])('given %s, should read %j', (_label, activity, expected) => {
    const actual = toActivityLabel(activity, { now: NOW });

    expect(actual).toEqual(expected);
  });

  test.each([
    [{ status: 'approved' }, 'borrower', 'Borrower notified of the approval'],
    [{ status: 'declined', reason: 'owner' }, 'borrower', 'Borrower notified of the decline'],
    [{ status: 'cancelled', reason: 'borrower' }, 'owner', 'Lender notified of the cancellation'],
    [{ status: 'returned' }, 'borrower', 'Borrower notified of the return'],
  ] as const)(
    'given a sent %j notification to the %s, should read %s',
    (event, recipient, expected) => {
      const actual = toActivityLabel(
        {
          activityId: 'event_1',
          notice: { kind: 'request_notification', event, recipient },
          delivery: { status: 'delivered', at: 1 },
        },
        { now: NOW },
      ).text;

      expect(actual).toEqual(expected);
    },
  );
});
