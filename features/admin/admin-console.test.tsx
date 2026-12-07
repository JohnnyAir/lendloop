// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { toErrorCode } from '@/convex/model/errors';
import { AdminConsole } from './admin-console';

const catchError = (run: () => unknown): unknown => {
  try {
    run();
    return undefined;
  } catch (error) {
    return error;
  }
};

const getCurrent = vi.hoisted(() => vi.fn<() => unknown>());

vi.mock('convex/react', () => ({ useQuery: getCurrent }));
// The tabs' contents run their own queries; this test covers only the gate around them.
vi.mock('./admin-loans', () => ({ AdminLoans: () => <p>Loans tab</p> }));
vi.mock('./admin-listings', () => ({ AdminListings: () => <p>Listings tab</p> }));
vi.mock('./admin-users', () => ({ AdminUsers: () => <p>Users tab</p> }));

afterEach(() => {
  cleanup();
  getCurrent.mockReset();
  vi.restoreAllMocks();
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

  test('given a user, should throw FORBIDDEN to the error page and render no tabs', () => {
    getCurrent.mockReturnValue({ firstName: 'Bob', role: 'user', isTrustedLender: false });
    // React logs the error it rethrows; keep the test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const actual = toErrorCode(catchError(() => render(<AdminConsole />)));
    const expected = 'FORBIDDEN';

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
