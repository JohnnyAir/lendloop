// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { ConvexError } from 'convex/values';
import { afterEach, describe, expect, test, vi } from 'vitest';
import SignedInError from './error';

afterEach(cleanup);

describe('signed-in error boundary', () => {
  test.each([
    [
      'a known code',
      new ConvexError({ code: 'UNAUTHENTICATED' }),
      'Your session has ended. Please sign in again.',
    ],
    [
      'server text',
      new Error('Server Error: index by_owner failed'),
      'Something went wrong. Please try again.',
    ],
  ])('given %s, should show only the friendly message', (_label, error, message) => {
    render(<SignedInError error={error} reset={vi.fn()} />);

    const actual = {
      friendly: screen.queryByText(message) !== null,
      serverText: screen.queryByText(/by_owner|UNAUTHENTICATED/) !== null,
    };
    const expected = { friendly: true, serverText: false };

    expect(actual).toEqual(expected);
  });

  test('given Try again pressed, should reset the boundary', () => {
    const reset = vi.fn();
    render(<SignedInError error={new Error('boom')} reset={reset} />);
    screen.getByRole('button', { name: 'Try again' }).click();

    const actual = reset.mock.calls.length;
    const expected = 1;

    expect(actual).toEqual(expected);
  });
});
