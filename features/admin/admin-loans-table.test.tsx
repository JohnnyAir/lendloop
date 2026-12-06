// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import { AdminLoansTable, type AdminLoan } from './admin-loans-table';

vi.mock('convex/react', () => ({ useQuery: () => undefined }));

afterEach(cleanup);

const LOAN: AdminLoan = {
  requestId: 'request_1' as Id<'borrowRequests'>,
  tool: { name: 'Cordless drill' },
  owner: { firstName: 'Alice' },
  borrower: { firstName: 'Bob' },
  startDate: '2027-01-05',
  endDate: '2027-01-09',
  phase: 'overdue',
  lastDeliveryStatus: 'failed',
};

const noop = () => undefined;

describe('AdminLoansTable', () => {
  test('given the first page loading, should show a loading status', () => {
    render(<AdminLoansTable state={{ status: 'loading' }} onLoadMore={noop} />);

    const actual = screen.queryByRole('status', { name: 'Loading loans' }) !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given no loans, should say so', () => {
    render(<AdminLoansTable state={{ status: 'empty' }} onLoadMore={noop} />);

    const actual = screen.queryByText('No loans here.') !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given a loan, should show its parties, dates, phase, last notification and activity', () => {
    render(
      <AdminLoansTable
        state={{ status: 'ready', items: [LOAN], more: 'none' }}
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
      'FailedActivity',
    ];

    expect(actual).toEqual(expected);
  });

  test('given loans, should have no detectable accessibility violations', async () => {
    const { container } = render(
      <AdminLoansTable
        state={{ status: 'ready', items: [LOAN], more: 'available' }}
        onLoadMore={noop}
      />,
    );

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
