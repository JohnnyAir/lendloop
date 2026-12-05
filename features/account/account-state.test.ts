import { describe, expect, it } from 'vitest';
import {
  INITIAL_SYNC,
  retrySync,
  toAccountState,
  toPendingAttempt,
  type SyncState,
} from './account-state';

const onRetry = () => undefined;
const failed: SyncState = { status: 'failed', attempt: 2, message: 'Something went wrong.' };

describe('toAccountState', () => {
  it('is loading while Convex auth is loading, whatever the sync state', () => {
    expect(
      toAccountState({ isLoading: true, isAuthenticated: false, sync: failed, onRetry }),
    ).toEqual({ status: 'loading' });
  });

  it('is signed out when Convex has no identity, even if a sync finished earlier', () => {
    expect(
      toAccountState({
        isLoading: false,
        isAuthenticated: false,
        sync: { status: 'ready' },
        onRetry,
      }),
    ).toEqual({ status: 'signed-out' });
  });

  it('is loading while the user row is syncing', () => {
    expect(
      toAccountState({ isLoading: false, isAuthenticated: true, sync: INITIAL_SYNC, onRetry }),
    ).toEqual({ status: 'loading' });
  });

  it('carries the message and the retry handler when the sync failed', () => {
    expect(
      toAccountState({ isLoading: false, isAuthenticated: true, sync: failed, onRetry }),
    ).toEqual({ status: 'failed', message: 'Something went wrong.', onRetry });
  });

  it('is ready only when authenticated and synced', () => {
    expect(
      toAccountState({
        isLoading: false,
        isAuthenticated: true,
        sync: { status: 'ready' },
        onRetry,
      }),
    ).toEqual({ status: 'ready' });
  });
});

describe('toPendingAttempt', () => {
  it('returns the attempt only while syncing', () => {
    expect(toPendingAttempt({ status: 'syncing', attempt: 3 })).toBe(3);
    expect(toPendingAttempt({ status: 'ready' })).toBeUndefined();
    expect(toPendingAttempt(failed)).toBeUndefined();
  });
});

describe('retrySync', () => {
  it('starts the next attempt after a failure', () => {
    expect(retrySync(failed)).toEqual({ status: 'syncing', attempt: 3 });
  });

  it('leaves other states unchanged', () => {
    expect(retrySync({ status: 'ready' })).toEqual({ status: 'ready' });
    expect(retrySync(INITIAL_SYNC)).toBe(INITIAL_SYNC);
  });
});
