// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import AdminPage from './page';

const { isCurrentUserAdmin, notFound } = vi.hoisted(() => ({
  isCurrentUserAdmin: vi.fn<() => Promise<boolean>>(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('next/navigation', () => ({ notFound }));
vi.mock('@/features/admin/admin-access', () => ({ isCurrentUserAdmin }));
vi.mock('@/features/admin/admin-console', () => ({ AdminConsole: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdminPage', () => {
  test('given a caller who is not an admin, should render the 404 page', async () => {
    isCurrentUserAdmin.mockResolvedValueOnce(false);

    const actual = AdminPage();

    await expect(actual).rejects.toThrow('NEXT_NOT_FOUND');
  });

  test('given an admin, should render the admin page', async () => {
    isCurrentUserAdmin.mockResolvedValueOnce(true);
    render(await AdminPage());

    const actual = screen.getByRole('heading', { level: 1 }).textContent;
    const expected = 'Admin';

    expect(actual).toEqual(expected);
  });

  test('given the role check fails, should fail rather than render or answer 404', async () => {
    isCurrentUserAdmin.mockRejectedValueOnce(new TypeError('fetch failed'));

    const page = AdminPage();
    await expect(page).rejects.toThrow('fetch failed');
    const actual = notFound.mock.calls.length;
    const expected = 0;

    expect(actual).toEqual(expected);
  });
});
