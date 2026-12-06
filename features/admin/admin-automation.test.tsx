// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { getFunctionName } from 'convex/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { AdminAutomation } from './admin-automation';

const paginated = vi.hoisted(() =>
  vi.fn<(...args: readonly unknown[]) => unknown>(() => ({
    results: [],
    status: 'Exhausted',
    loadMore: vi.fn(),
  })),
);

vi.mock('convex/react', () => ({ usePaginatedQuery: paginated }));

afterEach(cleanup);

describe('AdminAutomation', () => {
  test('given the tab opens, should query failed and unconfirmed deliveries and failed runs', () => {
    render(<AdminAutomation />);

    const actual = paginated.mock.calls.map(([query, ...rest]) => [
      getFunctionName(query as typeof api.admin.listWorkflowFailures),
      ...rest,
    ]);
    const options = { initialNumItems: PAGE_SIZE_MAX };
    const expected = [
      ['admin:listAutomationFailures', { status: 'failed' }, options],
      ['admin:listAutomationFailures', { status: 'claimed' }, options],
      ['admin:listWorkflowFailures', {}, options],
    ];

    expect(actual).toEqual(expected);
  });

  test('given the tab opens, should say when an unconfirmed reminder is claimed again', () => {
    render(<AdminAutomation />);

    const actual =
      screen.queryByText(/claimed again if the overdue workflow runs again that day/u) !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });
});
