import { describe, expect, test } from 'vitest';
import { buildNotificationPayload } from './notifications.ts';
import type { RequestEvent } from './requests.ts';

const RECIPIENT = { email: 'bob@example.com', firstName: 'Bob', role: 'admin' } as const;

const build = (event: RequestEvent, eventKey = 'notify:r1:x') =>
  buildNotificationPayload({
    eventKey,
    event,
    recipient: RECIPIENT,
    toolName: 'Cordless drill',
    startDate: '2027-01-10',
    endDate: '2027-01-12',
  });

describe('buildNotificationPayload', () => {
  test.each([
    [{ status: 'pending' }, 'request.created'],
    [{ status: 'approved' }, 'request.approved'],
    [{ status: 'returned' }, 'request.returned'],
  ] as const)('given %j, should send exactly the fields the email needs', (event, type) => {
    const actual = build(event);
    const expected = {
      eventKey: 'notify:r1:x',
      type,
      recipient: { email: 'bob@example.com', firstName: 'Bob' },
      tool: { name: 'Cordless drill' },
      dates: { start: '2027-01-10', end: '2027-01-12' },
    };

    expect(actual).toStrictEqual(expected);
  });

  test.each([
    [{ status: 'declined', reason: 'owner' }, 'request.declined'],
    [{ status: 'declined', reason: 'overlap' }, 'request.declined'],
    [{ status: 'cancelled', reason: 'borrower' }, 'request.cancelled'],
    [{ status: 'cancelled', reason: 'listing_removed' }, 'request.cancelled'],
    [{ status: 'cancelled', reason: 'expired' }, 'request.cancelled'],
  ] as const)('given %j, should add its reason and nothing else', (event, type) => {
    const actual = build(event);
    const expected = {
      eventKey: 'notify:r1:x',
      type,
      reason: event.reason,
      recipient: { email: 'bob@example.com', firstName: 'Bob' },
      tool: { name: 'Cordless drill' },
      dates: { start: '2027-01-10', end: '2027-01-12' },
    };

    expect(actual).toStrictEqual(expected);
  });
});
