// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AccountStatus } from './account-status.tsx';

afterEach(cleanup);

describe('AccountStatus', () => {
  test('given loading, should show a labelled loading status', () => {
    render(<AccountStatus state={{ status: 'loading' }} />);

    const actual = screen.getByRole('status').getAttribute('aria-label');
    const expected = 'Loading your account';

    expect(actual).toEqual(expected);
  });

  test('given a failed setup, should show the message and retry on click', () => {
    const onRetry = vi.fn();
    render(
      <AccountStatus state={{ status: 'failed', message: 'Please verify your email.', onRetry }} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    const actual = {
      heading: screen.getByRole('heading').textContent,
      message: screen.getByText('Please verify your email.').textContent,
      retries: onRetry.mock.calls.length,
    };
    const expected = {
      heading: "We couldn't set up your account",
      message: 'Please verify your email.',
      retries: 1,
    };

    expect(actual).toEqual(expected);
  });

  test('given a session Convex cannot confirm, should ask the user to sign in again', () => {
    render(<AccountStatus state={{ status: 'signed-out' }} />);

    const actual = screen.getByRole('heading').textContent;
    const expected = "We couldn't confirm your sign-in";

    expect(actual).toEqual(expected);
  });
});
