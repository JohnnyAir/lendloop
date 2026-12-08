// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import AdminPage from './page';

const { requireAdminPageAccess } = vi.hoisted(() => ({
  requireAdminPageAccess: vi.fn<() => Promise<void>>(),
}));

vi.mock('@/features/admin/admin-access', () => ({ requireAdminPageAccess }));
vi.mock('@/features/admin/admin-console', () => ({ AdminConsole: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdminPage', () => {
  test('given a caller the guard turns away, should render nothing of the page', async () => {
    requireAdminPageAccess.mockRejectedValueOnce(new Error('NEXT_NOT_FOUND'));

    const actual = AdminPage();

    await expect(actual).rejects.toThrow('NEXT_NOT_FOUND');
  });

  test('given an admin, should render the admin page', async () => {
    requireAdminPageAccess.mockResolvedValueOnce(undefined);
    render(await AdminPage());

    const actual = screen.getByRole('heading', { level: 1 }).textContent;
    const expected = 'Admin';

    expect(actual).toEqual(expected);
  });
});
