// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConvexError } from 'convex/values';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { TOOL_NAME_MAX } from '@/convex/model/validators';
import { Button } from '@/components/ui/button';
import { ToolFormSheet } from './tool-form-sheet';

const mutate = vi.hoisted(() => vi.fn<(args: unknown) => Promise<unknown>>());

vi.mock('convex/react', () => ({ useMutation: () => mutate }));

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

type SheetTool = NonNullable<Parameters<typeof ToolFormSheet>[0]['tool']>;

const EXISTING: SheetTool = {
  toolId: 'tool_1' as Id<'tools'>,
  name: 'Cordless drill',
  category: 'power_tools',
  condition: 'good',
  description: 'Two batteries included.',
};

const sheet = (tool?: SheetTool) => <ToolFormSheet tool={tool} trigger={<Button>Open</Button>} />;

const open = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
};

const openSheet = (tool?: SheetTool) => {
  render(sheet(tool));
  open();
};

const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

describe('ToolFormSheet', () => {
  test('given an empty form submitted, should show every field error and call nothing', () => {
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: 'List tool' }));

    const actual = {
      errors: screen.getAllByRole('alert').map((alert) => alert.textContent),
      calls: mutate.mock.calls.length,
    };
    const expected = {
      errors: [
        'Enter a name.',
        'Choose a category.',
        'Choose a condition.',
        'Enter a short description.',
      ],
      calls: 0,
    };

    expect(actual).toEqual(expected);
  });

  test('given a name one character too long, should explain the limit', () => {
    openSheet(EXISTING);
    type('Name', 'x'.repeat(TOOL_NAME_MAX + 1));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    const actual = screen.getAllByRole('alert').map((alert) => alert.textContent);
    const expected = [`Use at most ${String(TOOL_NAME_MAX)} characters.`];

    expect(actual).toEqual(expected);
  });

  test('given an edit saved twice quickly, should send one update with the trimmed fields and close', async () => {
    mutate.mockResolvedValue(null);
    openSheet(EXISTING);
    type('Name', '  Hammer drill ');
    const save = screen.getByRole('button', { name: 'Save changes' });
    fireEvent.click(save);
    fireEvent.click(screen.getByRole('button', { name: 'Saving…' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const actual = mutate.mock.calls;
    const expected = [[{ ...EXISTING, name: 'Hammer drill' }]];

    expect(actual).toEqual(expected);
  });

  test('given the server refuses, should show its friendly message and keep the form open', async () => {
    mutate.mockRejectedValue(new ConvexError({ code: 'NOT_FOUND' }));
    openSheet(EXISTING);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    const actual = (await screen.findByRole('alert')).textContent;
    const expected = 'That item no longer exists.';

    expect(actual).toEqual(expected);
  });

  test('given a saved edit and the tool updated by the server, should reopen with the current values', async () => {
    mutate.mockResolvedValue(null);
    const { rerender } = render(sheet(EXISTING));
    open();
    type('Name', 'Hammer drill');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    rerender(sheet({ ...EXISTING, name: 'Hammer drill (renamed elsewhere)' }));
    open();

    const actual = screen.getByLabelText<HTMLInputElement>('Name').value;
    const expected = 'Hammer drill (renamed elsewhere)';

    expect(actual).toEqual(expected);
  });

  test('given an edit abandoned, should reopen without the abandoned text', () => {
    openSheet(EXISTING);
    type('Name', 'Half-typed');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    open();

    const actual = screen.getByLabelText<HTMLInputElement>('Name').value;
    const expected = EXISTING.name;

    expect(actual).toEqual(expected);
  });

  test('given a save still running when the sheet is closed and reopened, should not submit again', () => {
    mutate.mockReturnValue(new Promise(() => undefined));
    openSheet(EXISTING);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Saving…' }));

    const actual = mutate.mock.calls.length;
    const expected = 1;

    expect(actual).toEqual(expected);
  });
});
