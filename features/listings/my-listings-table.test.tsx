// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import { MyListingsTable, type MyListing } from './my-listings-table';

vi.mock('convex/react', () => ({ useMutation: () => vi.fn() }));

afterEach(cleanup);

const LISTING: MyListing = {
  toolId: 'tool_1' as Id<'tools'>,
  name: 'Cordless drill',
  category: 'power_tools',
  condition: 'good',
  description: 'Two batteries included.',
  availability: 'on_loan',
};

const noop = () => undefined;

describe('MyListingsTable', () => {
  test('given the first page loading, should show a loading status', () => {
    render(<MyListingsTable state={{ status: 'loading' }} onLoadMore={noop} />);

    const actual = screen.queryByRole('status', { name: 'Loading your listings' }) !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given no listings, should invite the caller to list a tool', () => {
    render(<MyListingsTable state={{ status: 'empty' }} onLoadMore={noop} />);

    const actual = screen.queryByText(/You have not listed any tools yet/) !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given listings, should show a row per tool with its labels and actions', () => {
    render(
      <MyListingsTable
        state={{ status: 'ready', items: [LISTING], more: 'none' }}
        onLoadMore={noop}
      />,
    );

    const actual = {
      cells: screen.getAllByRole('cell').map((cell) => cell.textContent),
      actions: screen.getAllByRole('button').map((button) => button.textContent),
    };
    const expected = {
      cells: [
        'Cordless drill',
        'Power tools',
        'Good',
        'On loan',
        'Edit Cordless drillRemove Cordless drill',
      ],
      actions: ['Edit Cordless drill', 'Remove Cordless drill'],
    };

    expect(actual).toEqual(expected);
  });

  test('given listings, should have no detectable accessibility violations', async () => {
    const { container } = render(
      <MyListingsTable
        state={{ status: 'ready', items: [LISTING], more: 'available' }}
        onLoadMore={noop}
      />,
    );

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
