import { describe, expect, test } from 'vitest';
import {
  buildListingRemovedPayload,
  buildNotificationPayload,
  buildTrustedLenderPayload,
  listingRemovedKey,
  trustedLenderKey,
} from './notifications.ts';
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

describe('buildListingRemovedPayload', () => {
  test('given a removed listing, should send the owner only their name, email and the tool name', () => {
    const actual = buildListingRemovedPayload({
      eventKey: 'notify:tool:t1:removed',
      recipient: RECIPIENT,
      toolName: 'Cordless drill',
    });
    const expected = {
      eventKey: 'notify:tool:t1:removed',
      type: 'listing.removed',
      recipient: { email: 'bob@example.com', firstName: 'Bob' },
      tool: { name: 'Cordless drill' },
    };

    expect(actual).toStrictEqual(expected);
  });
});

describe('buildTrustedLenderPayload', () => {
  test.each([
    [true, 'trusted_lender.marked'],
    [false, 'trusted_lender.unmarked'],
  ] as const)('given trusted %s, should send %s with only the recipient', (trusted, type) => {
    const actual = buildTrustedLenderPayload({ eventKey: 'k', recipient: RECIPIENT, trusted });
    const expected = {
      eventKey: 'k',
      type,
      recipient: { email: 'bob@example.com', firstName: 'Bob' },
    };

    expect(actual).toStrictEqual(expected);
  });
});

describe('lender notification keys', () => {
  test('given a tool and mark changes, should key each notice to its subject and change', () => {
    const actual = [
      listingRemovedKey('t1'),
      trustedLenderKey({ userId: 'u1', trusted: true, at: 5 }),
      trustedLenderKey({ userId: 'u1', trusted: false, at: 9 }),
    ];
    const expected = [
      'notify:tool:t1:removed',
      'notify:user:u1:trusted:5',
      'notify:user:u1:untrusted:9',
    ];

    expect(actual).toEqual(expected);
  });
});
