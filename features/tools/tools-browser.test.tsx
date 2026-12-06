// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getFunctionName } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toLocalDate } from '@/convex/model/time';
import { stubJsdomLayout } from '@/lib/jsdom.test-helpers';
import type { ListedTool } from './tool-grid';
import { ToolsBrowser } from './tools-browser';

const NOTHING = { results: [], status: 'Exhausted', loadMore: () => undefined };

const paginated = vi.hoisted(() => vi.fn<(...args: readonly unknown[]) => unknown>());

vi.mock('convex/react', () => ({
  usePaginatedQuery: paginated,
  useMutation: () => vi.fn(),
  useQuery: () => undefined,
}));

stubJsdomLayout();

afterEach(() => {
  cleanup();
  paginated.mockReset();
});

const DRILL: ListedTool = {
  toolId: 'tool_1' as Id<'tools'>,
  name: 'Cordless drill',
  category: 'power_tools',
  condition: 'good',
  description: 'Two batteries included.',
  availability: 'available',
  owner: { firstName: 'Alice', isTrustedLender: false },
  isMine: false,
};

const renderBrowser = (result: (args: unknown) => unknown = () => NOTHING) => {
  paginated.mockImplementation((_query, args) => result(args));
  render(<ToolsBrowser />);
};

const pickCategory = (name: string): void => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Filter by category' }));
  fireEvent.click(screen.getByRole('option', { name }));
};

const tickAvailableOnly = (): void => {
  fireEvent.click(screen.getByRole('checkbox', { name: 'Show only available tools' }));
};

describe('ToolsBrowser', () => {
  test('given a category chosen, should query all listed tools for today, then that category', () => {
    const asOf = toLocalDate(Date.now());
    renderBrowser();
    pickCategory('Garden');

    const calls = paginated.mock.calls.map(([query, ...rest]) => [
      getFunctionName(query as typeof api.tools.list),
      ...rest,
    ]);
    const actual = [calls.at(0), calls.at(-1)];
    const expected = [
      ['tools:list', { asOf }, { initialNumItems: PAGE_SIZE_MAX }],
      ['tools:list', { asOf, category: 'garden' }, { initialNumItems: PAGE_SIZE_MAX }],
    ];

    expect(actual).toEqual(expected);
  });

  test('given show only available ticked, should ask for available tools only', () => {
    const asOf = toLocalDate(Date.now());
    renderBrowser();
    tickAvailableOnly();

    const actual = paginated.mock.calls.at(-1)?.[1];
    const expected = { asOf, availableOnly: true };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['no filters', (): void => undefined, 'No tools are listed here yet.'],
    [
      'a category',
      (): void => {
        pickCategory('Garden');
      },
      'No tools match these filters.',
    ],
    ['available only', tickAvailableOnly, 'No tools match these filters.'],
  ] as const)('given %s and no tools, should say %j', (_label, filter, expected) => {
    renderBrowser();
    filter();

    const actual = screen.getByText(/^No tools/).textContent;

    expect(actual).toEqual(expected);
  });

  test('given a new category loading, should keep the earlier tools on screen, dimmed and busy', () => {
    renderBrowser((args) =>
      args !== null && typeof args === 'object' && 'category' in args
        ? { results: [], status: 'LoadingFirstPage', loadMore: () => undefined }
        : { results: [DRILL], status: 'Exhausted', loadMore: () => undefined },
    );
    pickCategory('Garden');

    const card = screen.queryByText('Cordless drill', { selector: '[data-slot="card-title"]' });
    const region = card?.closest('[aria-busy]');
    const actual = {
      card: card !== null,
      busy: region?.getAttribute('aria-busy'),
      inert: region?.hasAttribute('inert'),
      skeleton: screen.queryByRole('status', { name: 'Loading tools' }) !== null,
    };
    const expected = { card: true, busy: 'true', inert: true, skeleton: false };

    expect(actual).toEqual(expected);
  });
});
