// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConvexError } from 'convex/values';
import { getFunctionName } from 'convex/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import type { RequestActionName } from './actions';
import { RequestAction } from './request-action';

const run = vi.hoisted(() => vi.fn<(args: unknown) => Promise<unknown>>());
const used = vi.hoisted(() => vi.fn<(mutation: unknown) => void>());

vi.mock('convex/react', () => ({
  useMutation: (mutation: unknown) => {
    used(mutation);
    return run;
  },
}));

afterEach(() => {
  cleanup();
  run.mockReset();
  used.mockReset();
});

const renderAction = (action: RequestActionName) =>
  render(
    <RequestAction
      action={action}
      requestId={'request_1' as Id<'borrowRequests'>}
      toolName="Cordless drill"
    />,
  );

describe('RequestAction', () => {
  test.each([
    ['approve', 'requests:approve', 'Approve Cordless drill'],
    ['decline', 'requests:decline', 'Decline Cordless drill'],
    ['cancel', 'requests:cancel', 'Cancel request Cordless drill'],
    ['markReturned', 'requests:markReturned', 'Mark returned Cordless drill'],
  ] as const)('given %s, should run %s from a button named %s', (action, name, label) => {
    renderAction(action);

    const actual = {
      mutation: getFunctionName(used.mock.calls[0]?.[0] as typeof api.requests.approve),
      label: screen.getByRole('button').textContent,
    };
    const expected = { mutation: name, label };

    expect(actual).toEqual(expected);
  });

  test('given a double click, should send the change once and show it is busy', async () => {
    run.mockReturnValue(new Promise(() => undefined));
    renderAction('approve');
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button').disabled).toEqual(true);
    });
    const actual = {
      calls: run.mock.calls,
      label: screen.getByRole('button').textContent,
    };
    const expected = { calls: [[{ requestId: 'request_1' }]], label: 'Approving… Cordless drill' };

    expect(actual).toEqual(expected);
  });

  test('given the server refuses, should explain why and allow a retry', async () => {
    run.mockRejectedValue(new ConvexError({ code: 'EXPIRED' }));
    renderAction('approve');
    fireEvent.click(screen.getByRole('button'));

    const actual = {
      message: (await screen.findByRole('alert')).textContent,
      disabled: screen.getByRole<HTMLButtonElement>('button').disabled,
    };
    const expected = {
      message: 'The start date of that request has passed, so it can no longer be approved.',
      disabled: false,
    };

    expect(actual).toEqual(expected);
  });
});
