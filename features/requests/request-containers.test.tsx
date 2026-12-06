// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getFunctionName } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { IncomingRequests } from './incoming-requests';
import { MyRequests } from './my-requests';

const REQUEST = {
  requestId: 'request_1',
  tool: { name: 'Cordless drill', category: 'power_tools' },
  startDate: '2099-01-10',
  endDate: '2099-01-12',
  state: { status: 'pending' },
  owner: { firstName: 'Alice' },
  borrower: { firstName: 'Bob' },
  latestActivity: null,
};

const paginated = vi.hoisted(() =>
  vi.fn<(...args: readonly unknown[]) => unknown>(() => ({
    results: [],
    status: 'Exhausted',
    loadMore: vi.fn(),
  })),
);

vi.mock('convex/react', () => ({
  usePaginatedQuery: paginated,
  useMutation: () => vi.fn(),
  useQuery: () => undefined,
}));

afterEach(() => {
  cleanup();
  paginated.mockClear();
});

const queriedWith = () =>
  paginated.mock.calls.map(([query, ...rest]) => [
    getFunctionName(query as typeof api.requests.listMine),
    ...rest,
  ]);

const withOneRequest = () => {
  paginated.mockReturnValueOnce({ results: [REQUEST], status: 'Exhausted', loadMore: vi.fn() });
};

describe('MyRequests', () => {
  test('given the page opens, should query only the caller’s own requests', () => {
    render(<MyRequests />);

    const actual = queriedWith();
    const expected = [['requests:listMine', {}, { initialNumItems: PAGE_SIZE_MAX }]];

    expect(actual).toEqual(expected);
  });

  test('given a pending request, should name the lender and offer only Cancel', () => {
    withOneRequest();
    render(<MyRequests />);

    const actual = {
      lender: screen.queryByRole('cell', { name: 'Alice' }) !== null,
      buttons: screen.getAllByRole('button').map((button) => button.textContent),
    };
    const expected = {
      lender: true,
      buttons: ['Activity', 'Cancel request Cordless drill'],
    };

    expect(actual).toEqual(expected);
  });
});

describe('IncomingRequests', () => {
  test('given the page opens, should query only requests for the caller’s tools', () => {
    render(<IncomingRequests />);

    const actual = queriedWith();
    const expected = [['requests:listIncoming', {}, { initialNumItems: PAGE_SIZE_MAX }]];

    expect(actual).toEqual(expected);
  });

  test('given a pending request, should name the borrower and offer Approve and Decline', () => {
    withOneRequest();
    render(<IncomingRequests />);

    const actual = {
      borrower: screen.queryByRole('cell', { name: 'Bob' }) !== null,
      buttons: screen.getAllByRole('button').map((button) => button.textContent),
    };
    const expected = {
      borrower: true,
      buttons: ['Activity', 'Approve Cordless drill', 'Decline Cordless drill'],
    };

    expect(actual).toEqual(expected);
  });
});
