import type { AccountState } from './account-status';

/** Progress of creating or refreshing the caller's user row. */
export type SyncState =
  | Readonly<{ status: 'syncing'; attempt: number }>
  | Readonly<{ status: 'ready' }>
  | Readonly<{ status: 'failed'; attempt: number; message: string }>;

export const INITIAL_SYNC: SyncState = { status: 'syncing', attempt: 0 };

type AccountStateInput = Readonly<{
  isLoading: boolean;
  isAuthenticated: boolean;
  sync: SyncState;
  onRetry: () => void;
}>;

/** The attempt the gate should run now, or undefined when nothing is pending. */
export const toPendingAttempt = (sync: SyncState): number | undefined =>
  sync.status === 'syncing' ? sync.attempt : undefined;

/** The next sync state after the user asks to retry a failed attempt. */
export const retrySync = (sync: SyncState): SyncState =>
  sync.status === 'failed' ? { status: 'syncing', attempt: sync.attempt + 1 } : sync;

/** Combines Convex auth state and the user-row sync into what the signed-in area shows. */
export const toAccountState = ({
  isLoading,
  isAuthenticated,
  sync,
  onRetry,
}: AccountStateInput): AccountState => {
  if (isLoading) return { status: 'loading' };
  if (!isAuthenticated) return { status: 'signed-out' };
  switch (sync.status) {
    case 'syncing':
      return { status: 'loading' };
    case 'failed':
      return { status: 'failed', message: sync.message, onRetry };
    case 'ready':
      return { status: 'ready' };
  }
};
