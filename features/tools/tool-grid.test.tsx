// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import type { ListState } from '@/features/lists/list-state';
import { ToolGrid, type ListedTool } from './tool-grid';

vi.mock('convex/react', () => ({ useMutation: () => vi.fn(), useQuery: () => undefined }));

afterEach(cleanup);

const tool = (overrides: Partial<ListedTool>): ListedTool => ({
  toolId: 'tool_1' as Id<'tools'>,
  name: 'Cordless drill',
  category: 'power_tools',
  condition: 'good',
  description: 'Two batteries included.',
  availability: 'available',
  owner: { firstName: 'Alice', isTrustedLender: false },
  isMine: false,
  ...overrides,
});

const READY: ListState<ListedTool> = {
  status: 'ready',
  items: [
    tool({}),
    tool({
      toolId: 'tool_2' as Id<'tools'>,
      name: 'Tent',
      category: 'camping',
      availability: 'overdue',
      owner: { firstName: 'Bob', isTrustedLender: true },
    }),
    tool({
      toolId: 'tool_3' as Id<'tools'>,
      name: 'Ladder',
      isMine: true,
      availability: 'on_loan',
    }),
  ],
  more: 'none',
};

const noop = () => undefined;

describe('ToolGrid', () => {
  test('given the first page loading, should show a loading status', () => {
    render(<ToolGrid state={{ status: 'loading' }} onLoadMore={noop} />);

    const actual = screen.queryByRole('status', { name: 'Loading tools' }) !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given no tools, should say none are listed', () => {
    render(<ToolGrid state={{ status: 'empty' }} onLoadMore={noop} />);

    const actual = screen.queryByText('No tools are listed here yet.') !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given tools, should show each with its availability, lender and Trusted Lender mark', () => {
    render(<ToolGrid state={READY} onLoadMore={noop} />);

    const actual = screen.getAllByRole('listitem').map((item) => item.textContent);
    const expected = [
      'Cordless drillPower tools · GoodTwo batteries included.Lender: AliceAvailableBorrow Cordless drill',
      'TentCamping · GoodTwo batteries included.Lender: BobTrusted LenderOverdueBorrow Tent',
      'LadderPower tools · GoodTwo batteries included.Your listingOn loan',
    ];

    expect(actual).toEqual(expected);
  });

  test('given tools, should offer edit and remove only on the caller’s own listing', () => {
    render(<ToolGrid state={READY} onLoadMore={noop} />);

    const actual = screen
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'))
      .filter((label) => label !== null);
    const expected = ['Edit Ladder', 'Remove Ladder'];

    expect(actual).toEqual(expected);
  });

  test('given tools, should offer Borrow only on neighbours’ listings', () => {
    render(<ToolGrid state={READY} onLoadMore={noop} />);

    const actual = screen
      .getAllByRole('button', { name: /^Borrow/u })
      .map((button) => button.textContent);
    const expected = ['Borrow Cordless drill', 'Borrow Tent'];

    expect(actual).toEqual(expected);
  });

  test('given tools, should have no detectable accessibility violations', async () => {
    const { container } = render(<ToolGrid state={READY} onLoadMore={noop} />);

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
