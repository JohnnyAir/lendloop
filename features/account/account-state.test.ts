import { describe, expect, test } from 'vitest';
import {
  INITIAL_SYNC,
  retrySync,
  toAccountState,
  toPendingAttempt,
  type SyncState,
} from './account-state';

const onRetry = () => undefined;
const failed: SyncState = { status: 'failed', attempt: 2, message: 'Something went wrong.' };
const ready: SyncState = { status: 'ready' };

describe('toAccountState', () => {
  test.each([
    ['auth loading after a failure', true, false, failed, { status: 'loading' }],
    ['no identity after an earlier sync', false, false, ready, { status: 'signed-out' }],
    ['a sync in progress', false, true, INITIAL_SYNC, { status: 'loading' }],
    ['a synced user', false, true, ready, { status: 'ready' }],
  ] as const)(
    'given %s, should return %j',
    (_label, isLoading, isAuthenticated, sync, expected) => {
      const actual = toAccountState({ isLoading, isAuthenticated, sync, onRetry });

      expect(actual).toEqual(expected);
    },
  );

  test('given a failed sync, should carry the message and the retry handler', () => {
    const actual = toAccountState({
      isLoading: false,
      isAuthenticated: true,
      sync: failed,
      onRetry,
    });
    const expected = { status: 'failed', message: 'Something went wrong.', onRetry };

    expect(actual).toEqual(expected);
  });
});

describe('toPendingAttempt', () => {
  test.each([
    ['syncing attempt 3', { status: 'syncing', attempt: 3 } as const, 3],
    ['ready', ready, undefined],
    ['failed', failed, undefined],
  ])('given %s, should return %s', (_label, sync, expected) => {
    const actual = toPendingAttempt(sync);

    expect(actual).toEqual(expected);
  });
});

describe('retrySync', () => {
  test.each([
    ['a failure on attempt 2', failed, { status: 'syncing', attempt: 3 }],
    ['ready', ready, ready],
    ['a sync in progress', INITIAL_SYNC, INITIAL_SYNC],
  ])('given %s, should return %j', (_label, sync, expected) => {
    const actual = retrySync(sync);

    expect(actual).toEqual(expected);
  });
});
