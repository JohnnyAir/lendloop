// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import { AdminUsersTable, type AdminUser } from './admin-users-table';

vi.mock('convex/react', () => ({ useMutation: () => vi.fn() }));

afterEach(cleanup);

const USERS: readonly AdminUser[] = [
  { userId: 'user_1' as Id<'users'>, firstName: 'Ada', role: 'admin', isTrustedLender: false },
  { userId: 'user_2' as Id<'users'>, firstName: 'Alice', role: 'user', isTrustedLender: true },
];

const noop = () => undefined;

describe('AdminUsersTable', () => {
  test('given users, should show each role and mark, with the matching toggle', () => {
    render(
      <AdminUsersTable state={{ status: 'ready', items: USERS, more: 'none' }} onLoadMore={noop} />,
    );

    const actual = screen.getAllByRole('row').map((row) => row.textContent);
    const expected = [
      'NameRoleTrusted LenderActions',
      'AdaAdminNoMark Trusted Lender',
      'AliceUserTrusted LenderRemove Trusted Lender',
    ];

    expect(actual).toEqual(expected);
  });

  test('given users, should have no detectable accessibility violations', async () => {
    const { container } = render(
      <AdminUsersTable
        state={{ status: 'ready', items: USERS, more: 'available' }}
        onLoadMore={noop}
      />,
    );

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
