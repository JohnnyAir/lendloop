// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConvexError } from 'convex/values';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { TrustedLenderButton } from './trusted-lender-button';

const setTrustedLender = vi.hoisted(() => vi.fn<(args: unknown) => Promise<unknown>>());

vi.mock('convex/react', () => ({ useMutation: () => setTrustedLender }));

afterEach(() => {
  cleanup();
  setTrustedLender.mockReset();
});

const USER_ID = 'user_1' as Id<'users'>;

describe('TrustedLenderButton', () => {
  test.each([
    [false, 'Mark Trusted Lender for Alice', true],
    [true, 'Remove Trusted Lender for Alice', false],
  ])(
    'given isTrustedLender %s, should offer %j and ask for trusted %s once',
    async (isTrustedLender, label, trusted) => {
      setTrustedLender.mockResolvedValue(null);
      render(
        <TrustedLenderButton
          userId={USER_ID}
          firstName="Alice"
          isTrustedLender={isTrustedLender}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: label }));
      fireEvent.click(screen.getByRole('button', { name: label }));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: label }).hasAttribute('disabled')).toBe(false);
      });
      const actual = setTrustedLender.mock.calls;
      const expected = [[{ userId: USER_ID, trusted }]];

      expect(actual).toEqual(expected);
    },
  );

  test('given the server refuses, should show the error message', async () => {
    setTrustedLender.mockRejectedValue(new ConvexError({ code: 'FORBIDDEN' }));
    render(<TrustedLenderButton userId={USER_ID} firstName="Alice" isTrustedLender={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark Trusted Lender for Alice' }));

    const actual = (await screen.findByRole('alert')).textContent;
    const expected = 'You do not have permission to do that.';

    expect(actual).toEqual(expected);
  });
});
