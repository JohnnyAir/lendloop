// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import type { IsoDate } from '@/convex/model/time';
import type { ListState } from '@/features/lists/list-state';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import { RequestsTable, type RequestRow, type RequestsTableCopy } from './requests-table';

vi.mock('convex/react', () => ({ useMutation: () => vi.fn(), useQuery: () => undefined }));

afterEach(cleanup);

type Row = RequestRow & Readonly<{ borrower: Readonly<{ firstName: string }> }>;

const asOf = '2027-01-10' as IsoDate;
const NOW = Date.parse('2027-01-10T12:00:00Z');
const HOUR = 3_600_000;

const COPY: RequestsTableCopy = {
  party: 'owner',
  otherParty: 'Borrower',
  loading: 'Loading incoming requests',
  empty: 'No requests yet.',
};

const row = (id: string, overrides: Partial<Row>): Row => ({
  requestId: id as Id<'borrowRequests'>,
  tool: { name: 'Cordless drill', category: 'power_tools' },
  startDate: '2027-01-12',
  endDate: '2027-01-14',
  state: { status: 'pending' },
  borrower: { firstName: 'Bob' },
  latestActivity: null,
  ...overrides,
});

const READY: ListState<Row> = {
  status: 'ready',
  items: [
    row('r1', {
      note: 'For a shelf',
      latestActivity: {
        activityId: 'event_1',
        notice: { kind: 'request_notification', event: { status: 'pending' }, recipient: 'owner' },
        delivery: { status: 'delivered', at: NOW - 3 * HOUR },
      },
    }),
    row('r2', {
      tool: { name: 'Tent', category: 'camping' },
      startDate: '2027-01-01',
      endDate: '2027-01-09',
      state: { status: 'approved', approvedAt: 1 },
      latestActivity: {
        activityId: 'event_2',
        notice: { kind: 'overdue_reminder', date: '2027-01-10' },
        delivery: { status: 'failed', at: NOW - 2 * HOUR },
      },
    }),
    row('r3', {
      tool: { name: 'Ladder', category: 'garden' },
      startDate: '2027-01-10',
      endDate: '2027-01-10',
      state: { status: 'returned', approvedAt: 1, returnedAt: 2 },
    }),
  ],
  more: 'available',
};

const noop = () => undefined;

const renderTable = (state: ListState<Row>, onLoadMore = noop) =>
  render(
    <RequestsTable
      state={state}
      asOf={asOf}
      now={NOW}
      copy={COPY}
      otherNameOf={(request) => request.borrower.firstName}
      onLoadMore={onLoadMore}
    />,
  );

describe('RequestsTable', () => {
  test('given the first page loading, should show a loading status', () => {
    renderTable({ status: 'loading' });

    const actual = screen.queryByRole('status', { name: 'Loading incoming requests' }) !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given no requests, should show the empty message', () => {
    renderTable({ status: 'empty' });

    const actual = screen.queryByText('No requests yet.') !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given requests, should show each with its dates, party, status and actions', () => {
    renderTable(READY);

    const actual = screen
      .getAllByRole('row')
      .slice(1)
      .map((tableRow) => tableRow.textContent);
    const expected = [
      'Cordless drillPower tools“For a shelf”12 Jan 2027 – 14 Jan 2027BobPendingLender notified of the new request · 3 hours agoActivityApprove Cordless drillDecline Cordless drill',
      'TentCamping1 Jan 2027 – 9 Jan 2027BobOverdueReminder failed · 2 hours agoActivityMark returned Tent',
      'LadderGarden10 Jan 2027BobReturnedActivity',
    ];

    expect(actual).toEqual(expected);
  });

  test('given an overdue loan, should highlight only its row', () => {
    renderTable(READY);

    const actual = screen
      .getAllByRole('row')
      .slice(1)
      .map((tableRow) => tableRow.className.includes('bg-destructive'));
    const expected = [false, true, false];

    expect(actual).toEqual(expected);
  });

  test('given more requests to load, should load them when asked', () => {
    const onLoadMore = vi.fn();
    renderTable(READY, onLoadMore);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));

    const actual = onLoadMore.mock.calls.length;
    const expected = 1;

    expect(actual).toEqual(expected);
  });

  test('given requests, should have no detectable accessibility violations', async () => {
    const { container } = renderTable(READY);

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
