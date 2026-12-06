// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import { AdminLoansTable, type AdminLoan } from './admin-loans-table';

vi.mock('convex/react', () => ({ useQuery: () => undefined }));

afterEach(cleanup);

const NOW = Date.parse('2027-01-10T12:00:00Z');
const HOUR = 3_600_000;

const LOAN: AdminLoan = {
  requestId: 'request_1' as Id<'borrowRequests'>,
  tool: { name: 'Cordless drill' },
  owner: { firstName: 'Alice' },
  borrower: { firstName: 'Bob' },
  startDate: '2027-01-05',
  endDate: '2027-01-09',
  phase: 'overdue',
  latestActivity: {
    activityId: 'event_1' as Id<'automationEvents'>,
    notice: { kind: 'overdue_reminder', date: '2027-01-10' },
    delivery: { status: 'claimed', at: NOW - 3 * HOUR, leaseUntil: NOW - HOUR },
  },
};

const noop = () => undefined;

describe('AdminLoansTable', () => {
  test('given the first page loading, should show a loading status', () => {
    render(<AdminLoansTable state={{ status: 'loading' }} now={NOW} onLoadMore={noop} />);

    const actual = screen.queryByRole('status', { name: 'Loading loans' }) !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given no loans, should say so', () => {
    render(<AdminLoansTable state={{ status: 'empty' }} now={NOW} onLoadMore={noop} />);

    const actual = screen.queryByText('No loans here.') !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given a loan, should show its parties, dates, phase and an unconfirmed latest reminder as not confirmed', () => {
    render(
      <AdminLoansTable
        state={{ status: 'ready', items: [LOAN], more: 'none' }}
        now={NOW}
        onLoadMore={noop}
      />,
    );

    const actual = screen.getAllByRole('cell').map((cell) => cell.textContent);
    const expected = [
      'Cordless drill',
      'Alice',
      'Bob',
      '2027-01-05 to 2027-01-09',
      'Overdue',
      'Reminder not confirmed · 1 hour agoActivity',
    ];

    expect(actual).toEqual(expected);
  });

  test('given loans, should have no detectable accessibility violations', async () => {
    const { container } = render(
      <AdminLoansTable
        state={{ status: 'ready', items: [LOAN], more: 'available' }}
        now={NOW}
        onLoadMore={noop}
      />,
    );

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test('given a loan with no notification yet, should say none yet', () => {
    render(
      <AdminLoansTable
        state={{ status: 'ready', items: [{ ...LOAN, latestActivity: null }], more: 'none' }}
        now={NOW}
        onLoadMore={noop}
      />,
    );

    const actual = screen.getAllByRole('cell').at(-1)?.textContent;
    const expected = 'None yetActivity';

    expect(actual).toEqual(expected);
  });
});
