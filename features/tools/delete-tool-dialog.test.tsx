// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { DeleteToolDialog } from './delete-tool-dialog';

const remove = vi.hoisted(() => vi.fn<(args: unknown) => Promise<unknown>>());

const useMutation = vi.hoisted(() => vi.fn<(reference: unknown) => unknown>());

vi.mock('convex/react', () => ({ useMutation }));

beforeEach(() => {
  useMutation.mockReturnValue(remove);
});

afterEach(() => {
  cleanup();
  remove.mockReset();
  useMutation.mockReset();
});

const openDialog = () => {
  render(
    <DeleteToolDialog
      toolId={'tool_1' as Id<'tools'>}
      name="Cordless drill"
      trigger={<Button>Remove</Button>}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
};

describe('DeleteToolDialog', () => {
  test('given removal confirmed twice quickly, should remove once and close', async () => {
    remove.mockResolvedValue(null);
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Remove listing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Removing…' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    const actual = remove.mock.calls;
    const expected = [[{ toolId: 'tool_1' }]];

    expect(actual).toEqual(expected);
  });

  test('given the tool is out on loan, should explain why and stay open', async () => {
    remove.mockRejectedValue(new ConvexError({ code: 'LOAN_ACTIVE' }));
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Remove listing' }));

    const actual = (await screen.findByRole('alert')).textContent;
    const expected = 'This tool is out on loan. Mark it returned before removing it.';

    expect(actual).toEqual(expected);
  });

  test('given Keep listing pressed, should close without removing', async () => {
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Keep listing' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    const actual = remove.mock.calls.length;
    const expected = 0;

    expect(actual).toEqual(expected);
  });

  test.each([
    ['owner', 'tools:remove', /loans that have not started will be cancelled\. This/],
    ['admin', 'admin:removeTool', /a loan in progress stays until it is returned/],
  ] as const)(
    'given the %s scope, should use %s and explain what removal does',
    (scope, functionName, description) => {
      render(
        <DeleteToolDialog
          scope={scope}
          toolId={'tool_1' as Id<'tools'>}
          name="Cordless drill"
          trigger={<Button>Remove</Button>}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

      const reference = useMutation.mock.calls[0]?.[0] as FunctionReference<'mutation'>;
      const actual = {
        functionName: getFunctionName(reference),
        description: description.test(screen.getByRole('alertdialog').textContent),
      };
      const expected = { functionName, description: true };

      expect(actual).toEqual(expected);
    },
  );
});
