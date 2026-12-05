// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { AppSidebar } from './app-sidebar';

const getCurrent = vi.hoisted(() => vi.fn<() => unknown>());

vi.mock('next/navigation', () => ({ usePathname: () => '/app/listings' }));
vi.mock('convex/react', () => ({ useQuery: getCurrent }));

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
  test('given the listings page, should link every section and mark only listings current', () => {
    getCurrent.mockReturnValue({ firstName: 'Bob', role: 'user', isTrustedLender: false });

    const actual = renderLinks();
    const expected = [
      { name: 'Dashboard', href: '/app', current: null },
      { name: 'Browse tools', href: '/app/tools', current: null },
      { name: 'My listings', href: '/app/listings', current: 'page' },
      { name: 'My requests', href: '/app/requests', current: null },
      { name: 'Incoming requests', href: '/app/incoming', current: null },
    ];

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
