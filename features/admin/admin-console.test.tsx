// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AdminConsole } from './admin-console';

const getCurrent = vi.hoisted(() => vi.fn<() => unknown>());

vi.mock('convex/react', () => ({ useQuery: getCurrent }));
// The tabs' contents run their own queries; this test covers only the gate around them.
vi.mock('./admin-loans', () => ({ AdminLoans: () => <p>Loans tab</p> }));
vi.mock('./admin-listings', () => ({ AdminListings: () => <p>Listings tab</p> }));
vi.mock('./admin-users', () => ({ AdminUsers: () => <p>Users tab</p> }));

afterEach(() => {
  cleanup();
  getCurrent.mockReset();
});

describe('AdminConsole', () => {
  test('given the role still loading, should show a loading status and no tabs', () => {
    getCurrent.mockReturnValue(undefined);
    render(<AdminConsole />);

    const actual = {
      loading: screen.queryByRole('status', { name: 'Loading admin tools' }) !== null,
      tabs: screen.queryAllByRole('tab').length,
    };
    const expected = { loading: true, tabs: 0 };

    expect(actual).toEqual(expected);
  });

  test('given a user, should explain the page is for admins and show no tabs', () => {
    getCurrent.mockReturnValue({ firstName: 'Bob', role: 'user', isTrustedLender: false });
    render(<AdminConsole />);

    const actual = {
      notice: screen.queryByText(/Only admins can use this page/) !== null,
      tabs: screen.queryAllByRole('tab').length,
    };
    const expected = { notice: true, tabs: 0 };

    expect(actual).toEqual(expected);
  });

  test('given an admin, should show the loans, listings, users and automation tabs with loans open', () => {
    getCurrent.mockReturnValue({ firstName: 'Ada', role: 'admin', isTrustedLender: false });
    render(<AdminConsole />);

    const actual = {
      tabs: screen.getAllByRole('tab').map((tab) => tab.textContent),
      open: screen.getByRole('tabpanel').textContent,
    };
    const expected = { tabs: ['Loans', 'Listings', 'Users', 'Automation'], open: 'Loans tab' };

    expect(actual).toEqual(expected);
  });
});
