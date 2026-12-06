// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import AuthLayout from '@/app/(auth)/layout';
import PublicLayout from '@/app/(public)/layout';

vi.mock('@/components/site-header', () => ({ SiteHeader: () => <header>site header</header> }));
vi.mock('@/components/site-footer', () => ({ SiteFooter: () => <footer>site footer</footer> }));

afterEach(cleanup);

const LAYOUTS: readonly (readonly [string, (props: { children: ReactNode }) => ReactNode])[] = [
  ['public', PublicLayout],
  ['auth', AuthLayout],
];

describe('site shell layouts', () => {
  test.each(LAYOUTS)(
    'given the %s layout, should put the page between the site header and footer',
    (_name, Layout) => {
      render(<Layout>page content</Layout>);

      const actual = {
        header: screen.getByRole('banner').textContent,
        main: screen.getByRole('main').textContent,
        footer: screen.getByRole('contentinfo').textContent,
      };
      const expected = { header: 'site header', main: 'page content', footer: 'site footer' };

      expect(actual).toEqual(expected);
    },
  );
});
