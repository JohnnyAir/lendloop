// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { AppSidebar } from './app-sidebar';

vi.mock('next/navigation', () => ({ usePathname: () => '/app/listings' }));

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
  vi.unstubAllGlobals();
});

describe('AppSidebar', () => {
  test('given the listings page, should link every section and mark only listings current', () => {
    render(
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>,
    );

    const actual = screen.getAllByRole('link').map((link) => ({
      name: link.textContent,
      href: link.getAttribute('href'),
      current: link.getAttribute('aria-current'),
    }));
    const expected = [
      { name: 'Dashboard', href: '/app', current: null },
      { name: 'Browse tools', href: '/app/tools', current: null },
      { name: 'My listings', href: '/app/listings', current: 'page' },
      { name: 'My requests', href: '/app/requests', current: null },
      { name: 'Incoming requests', href: '/app/incoming', current: null },
    ];

    expect(actual).toEqual(expected);
  });
});
