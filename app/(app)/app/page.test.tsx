import { describe, expect, test, vi } from 'vitest';
import AppIndexPage from './page';

const redirect = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ redirect }));

describe('AppIndexPage', () => {
  test('given /app, should redirect to Browse tools', () => {
    AppIndexPage();

    const actual = redirect.mock.calls;
    const expected = [['/app/tools']];

    expect(actual).toEqual(expected);
  });
});
