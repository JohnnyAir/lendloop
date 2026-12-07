import { ConvexError } from 'convex/values';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { api } from '@/convex/_generated/api';
import { isCurrentUserAdmin } from './admin-access';

const { getToken, fetchQuery } = vi.hoisted(() => ({
  getToken: vi.fn<(options: unknown) => Promise<string | null>>(),
  fetchQuery: vi.fn<(...args: readonly unknown[]) => Promise<unknown>>(),
}));

vi.mock('@clerk/nextjs/server', () => ({ auth: () => Promise.resolve({ getToken }) }));
vi.mock('convex/nextjs', () => ({ fetchQuery }));

afterEach(() => {
  vi.resetAllMocks();
});

describe('isCurrentUserAdmin', () => {
  test.each([
    ['admin', true],
    ['user', false],
  ] as const)('given a caller with the %s role, should answer %s', async (role, expected) => {
    getToken.mockResolvedValue('token');
    fetchQuery.mockResolvedValue({ firstName: 'Ada', role, isTrustedLender: false });

    const actual = await isCurrentUserAdmin();

    expect(actual).toEqual(expected);
  });

  test('given a session, should ask Convex for the caller with their Convex token', async () => {
    getToken.mockResolvedValue('token');
    fetchQuery.mockResolvedValue({ firstName: 'Ada', role: 'admin', isTrustedLender: false });
    await isCurrentUserAdmin();

    const actual = { token: getToken.mock.calls, query: fetchQuery.mock.calls };
    const expected = {
      token: [[{ template: 'convex' }]],
      query: [[api.users.getCurrent, {}, { token: 'token' }]],
    };

    expect(actual).toEqual(expected);
  });

  test('given no session token, should answer false without asking Convex', async () => {
    getToken.mockResolvedValue(null);

    const actual = { isAdmin: await isCurrentUserAdmin(), calls: fetchQuery.mock.calls.length };
    const expected = { isAdmin: false, calls: 0 };

    expect(actual).toEqual(expected);
  });

  test('given a caller Convex has no user row for yet, should answer false', async () => {
    getToken.mockResolvedValue('token');
    fetchQuery.mockRejectedValue(new ConvexError({ code: 'UNAUTHENTICATED' }));

    const actual = await isCurrentUserAdmin();

    expect(actual).toEqual(false);
  });

  test('given Convex is unreachable, should fail rather than answer', async () => {
    getToken.mockResolvedValue('token');
    fetchQuery.mockRejectedValue(new TypeError('fetch failed'));

    const actual = isCurrentUserAdmin();

    await expect(actual).rejects.toThrow('fetch failed');
  });
});
