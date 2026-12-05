// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import HomePage from './page';

vi.mock('@/features/public-tools/hero-actions', () => ({ HeroActions: () => null }));
vi.mock('@/features/public-tools/public-tools-section', () => ({
  PublicToolsSection: () => null,
}));

afterEach(cleanup);

describe('HomePage', () => {
  test('given a visitor, should show the name, the tagline and the tools heading', () => {
    render(<HomePage />);

    const actual = {
      name: screen.getByRole('heading', { level: 1 }).textContent,
      tagline: screen.queryByText("Borrow what you need. Lend what you don't.") !== null,
      tools: screen.queryByRole('region', { name: 'Available today' }) !== null,
    };
    const expected = { name: 'LendLoop', tagline: true, tools: true };

    expect(actual).toEqual(expected);
  });
});
