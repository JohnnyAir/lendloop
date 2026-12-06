// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import { HeroActions } from './hero-actions';

const isSignedIn = vi.hoisted(() => vi.fn(() => false));

vi.mock('@clerk/nextjs', () => ({
  Show: ({
    when,
    children,
  }: Readonly<{ when: 'signed-in' | 'signed-out'; children: ReactNode }>) =>
    (when === 'signed-in') === isSignedIn() ? children : null,
}));

afterEach(cleanup);

describe('HeroActions', () => {
  test.each([
    [false, 'Sign in to lend or borrow', '/sign-in'],
    [true, 'Browse tools', '/app/tools'],
  ])('given signed in is %s, should link %s to %s', (signedIn, name, expected) => {
    isSignedIn.mockReturnValue(signedIn);
    render(<HeroActions />);

    const actual = screen.getByRole('link', { name }).getAttribute('href');

    expect(actual).toEqual(expected);
  });

  test('given a signed-out visitor, should have no axe violations', async () => {
    isSignedIn.mockReturnValue(false);
    const { container } = render(<HeroActions />);

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
