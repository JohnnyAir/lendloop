// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import { AdminListingsTable, type AdminListing } from './admin-listings-table';

vi.mock('convex/react', () => ({ useMutation: () => vi.fn() }));

afterEach(cleanup);

const LISTING: AdminListing = {
  toolId: 'tool_1' as Id<'tools'>,
  name: 'Cordless drill',
  category: 'power_tools',
  condition: 'good',
  description: 'Two batteries included.',
  availability: 'on_loan',
  owner: { firstName: 'Alice', isTrustedLender: true },
  isMine: false,
};

const noop = () => undefined;

describe('AdminListingsTable', () => {
  test('given no listings, should say so', () => {
    render(<AdminListingsTable state={{ status: 'empty' }} onLoadMore={noop} />);

    const actual = screen.queryByText('No tools are listed.') !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given a listing, should show its lender with the Trusted Lender mark and a remove action', () => {
    render(
      <AdminListingsTable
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
        'AliceTrusted Lender',
        'On loan',
        'Remove Cordless drill',
      ],
      actions: ['Remove Cordless drill'],
    };

    expect(actual).toEqual(expected);
  });

  test('given listings, should have no detectable accessibility violations', async () => {
    const { container } = render(
      <AdminListingsTable
        state={{ status: 'ready', items: [LISTING], more: 'available' }}
        onLoadMore={noop}
      />,
    );

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
