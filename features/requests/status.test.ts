import { describe, expect, test } from 'vitest';
import type { IsoDate } from '@/convex/model/time';
import { toStatusBadge } from './status';

const asOf = '2027-01-10' as IsoDate;
const approved = { status: 'approved', approvedAt: 0 } as const;

describe('toStatusBadge', () => {
  test.each([
    [
      'a pending request',
      '2027-01-11',
      '2027-01-12',
      { status: 'pending' },
      'Pending',
      'secondary',
    ],
    [
      'an approved loan starting tomorrow',
      '2027-01-11',
      '2027-01-12',
      approved,
      'Approved',
      'default',
    ],
    ['an approved loan due today', '2027-01-08', '2027-01-10', approved, 'On loan', 'default'],
    [
      'an approved loan that ended yesterday',
      '2027-01-05',
      '2027-01-09',
      approved,
      'Overdue',
      'destructive',
    ],
    [
      'a loan returned late',
      '2027-01-05',
      '2027-01-09',
      { status: 'returned', approvedAt: 0, returnedAt: 0 },
      'Returned',
      'outline',
    ],
    [
      'a request declined for overlap',
      '2027-01-11',
      '2027-01-12',
      { status: 'declined', declinedAt: 0, reason: 'overlap' },
      'Declined: dates taken',
      'outline',
    ],
    [
      'a request that expired',
      '2027-01-05',
      '2027-01-06',
      { status: 'cancelled', cancelledAt: 0, reason: 'expired' },
      'Expired',
      'outline',
    ],
  ] as const)('given %s, should show %s', (_label, startDate, endDate, state, label, variant) => {
    const actual = toStatusBadge({ startDate, endDate, state }, { asOf });
    const expected = { label, variant };

    expect(actual).toEqual(expected);
  });
});
