// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { NavUser } from './nav-user';

const useUser = vi.hoisted(() => vi.fn<() => unknown>());
const signOut = vi.hoisted(() => vi.fn<() => Promise<void>>());
const openUserProfile = vi.hoisted(() => vi.fn());

vi.mock('@clerk/nextjs', () => ({ useUser, useClerk: () => ({ signOut, openUserProfile }) }));

const ADA = {
  fullName: 'Ada Lovelace',
  firstName: 'Ada',
  primaryEmailAddress: { emailAddress: 'ada@example.com' },
  imageUrl: 'https://img.clerk.com/ada',
};

beforeEach(() => {
  // jsdom has no matchMedia; a wide screen renders the desktop sidebar.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  useUser.mockReturnValue({ user: ADA });
  signOut.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const renderNavUser = () =>
  render(
    <SidebarProvider>
      <NavUser />
    </SidebarProvider>,
  );

const choose = (name: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Account menu' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name }));
};

describe('NavUser', () => {
  test('given a signed-in user, should show their name and email', () => {
    renderNavUser();

    const button = within(screen.getByRole('button', { name: 'Account menu' }));
    const actual = {
      name: button.queryByText('Ada Lovelace') !== null,
      email: button.queryByText('ada@example.com') !== null,
    };
    const expected = { name: true, email: true };

    expect(actual).toEqual(expected);
  });

  test('given Clerk still loading the user, should show a loading placeholder', () => {
    useUser.mockReturnValue({ user: undefined });
    renderNavUser();

    const actual = {
      loading: screen.queryByLabelText('Loading account') !== null,
      menu: screen.queryByRole('button', { name: 'Account menu' }) !== null,
    };
    const expected = { loading: true, menu: false };

    expect(actual).toEqual(expected);
  });

  test('given Clerk reports no user, should render nothing', () => {
    useUser.mockReturnValue({ user: null });
    const { container } = renderNavUser();

    const actual = container.querySelector('[data-sidebar="menu"]');
    const expected = null;

    expect(actual).toEqual(expected);
  });

  test('given sign out chosen, should sign out to the home page', () => {
    renderNavUser();
    choose('Sign out');

    const actual = signOut.mock.calls;
    const expected = [[{ redirectUrl: '/' }]];

    expect(actual).toEqual(expected);
  });

  test('given sign out fails, should say so', async () => {
    signOut.mockRejectedValue(new Error('network down'));
    renderNavUser();
    choose('Sign out');
    await act(() => Promise.resolve());

    const actual = screen.getByRole('alert').textContent;
    const expected = 'Could not sign out. Please try again.';

    expect(actual).toEqual(expected);
  });

  test('given account chosen, should open the Clerk profile', () => {
    renderNavUser();
    choose('Account');

    const actual = openUserProfile.mock.calls.length;
    const expected = 1;

    expect(actual).toEqual(expected);
  });
});
