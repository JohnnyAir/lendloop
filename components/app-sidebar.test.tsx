// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { AppSidebar } from './app-sidebar';

const getCurrent = vi.hoisted(() => vi.fn<() => unknown>());

const pathname = vi.hoisted(() => vi.fn(() => '/app/listings'));

vi.mock('next/navigation', () => ({ usePathname: pathname }));
vi.mock('convex/react', () => ({ useQuery: getCurrent }));
vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({ user: undefined }),
  useClerk: () => ({ openUserProfile: vi.fn(), signOut: vi.fn() }),
}));

beforeEach(() => {
  // jsdom has no matchMedia; a wide screen renders the desktop sidebar.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  getCurrent.mockReset();
  pathname.mockReturnValue('/app/listings');
  vi.unstubAllGlobals();
});

const renderLinks = () => {
  render(
    <SidebarProvider>
      <AppSidebar />
    </SidebarProvider>,
  );
  return screen.getAllByRole('link').map((link) => ({
    name: link.textContent,
    href: link.getAttribute('href'),
    current: link.getAttribute('aria-current'),
  }));
};

describe('AppSidebar', () => {
  test('given the listings page, should link home and every section and mark only listings current', () => {
    getCurrent.mockReturnValue({ firstName: 'Bob', role: 'user', isTrustedLender: false });

    const actual = renderLinks();
    const expected = [
      { name: 'LendLoop', href: '/', current: null },
      { name: 'Browse tools', href: '/app/tools', current: null },
      { name: 'My listings', href: '/app/listings', current: 'page' },
      { name: 'My requests', href: '/app/requests', current: null },
      { name: 'Incoming requests', href: '/app/incoming', current: null },
    ];

    expect(actual).toEqual(expected);
  });

  test('given a page below listings, should mark only listings current', () => {
    getCurrent.mockReturnValue({ firstName: 'Bob', role: 'user', isTrustedLender: false });
    pathname.mockReturnValue('/app/listings/new');

    const actual = renderLinks()
      .filter(({ current }) => current === 'page')
      .map(({ href }) => href);
    const expected = ['/app/listings'];

    expect(actual).toEqual(expected);
  });

  test('given an admin, should add the admin section last', () => {
    getCurrent.mockReturnValue({ firstName: 'Ada', role: 'admin', isTrustedLender: false });

    const actual = renderLinks().at(-1);
    const expected = { name: 'Admin', href: '/app/admin', current: null };

    expect(actual).toEqual(expected);
  });

  test('given the role still loading, should not show the admin section', () => {
    getCurrent.mockReturnValue(undefined);

    const actual = renderLinks().some(({ href }) => href === '/app/admin');
    const expected = false;

    expect(actual).toEqual(expected);
  });
});
