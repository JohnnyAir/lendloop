// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CurrentUserGate } from './current-user-gate.tsx';

const useAuth = vi.hoisted(() => vi.fn(() => ({ userId: 'user_a' })));
const ensureCurrent = vi.hoisted(() => vi.fn<() => Promise<string>>());

vi.mock('@clerk/nextjs', () => ({ useAuth }));
vi.mock('convex/react', () => ({
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
  useMutation: () => ensureCurrent,
}));

const settle = () => act(() => Promise.resolve());

const renderGate = () => render(<CurrentUserGate>signed-in app</CurrentUserGate>);

beforeEach(() => {
  useAuth.mockReturnValue({ userId: 'user_a' });
  ensureCurrent.mockReset();
  ensureCurrent.mockResolvedValue('row');
});

afterEach(cleanup);

describe('CurrentUserGate', () => {
  test('given the user row is synced, should render the app', async () => {
    renderGate();
    await settle();

    const actual = {
      app: screen.queryByText('signed-in app') !== null,
      calls: ensureCurrent.mock.calls.length,
    };
    const expected = { app: true, calls: 1 };

    expect(actual).toEqual(expected);
  });

  test('given the Clerk user switches, should hide the app and sync the new user first', async () => {
    const { rerender } = renderGate();
    await settle();
    ensureCurrent.mockReturnValue(new Promise(() => undefined));
    useAuth.mockReturnValue({ userId: 'user_b' });
    rerender(<CurrentUserGate>signed-in app</CurrentUserGate>);
    await settle();

    const actual = {
      app: screen.queryByText('signed-in app') !== null,
      loading: screen.queryByRole('status') !== null,
      calls: ensureCurrent.mock.calls.length,
    };
    const expected = { app: false, loading: true, calls: 2 };

    expect(actual).toEqual(expected);
  });

  test('given the sync fails, should show the error and retry on click', async () => {
    ensureCurrent.mockRejectedValueOnce(new Error('network down'));
    renderGate();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();

    const actual = {
      app: screen.queryByText('signed-in app') !== null,
      calls: ensureCurrent.mock.calls.length,
    };
    const expected = { app: true, calls: 2 };

    expect(actual).toEqual(expected);
  });
});
