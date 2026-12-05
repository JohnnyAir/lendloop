'use client';

import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useConvexAuth, useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { toErrorMessage } from '@/lib/app-error';
import { AccountStatus, type AccountState } from './account-status';

type CurrentUserGateProps = Readonly<{ children: ReactNode }>;

type SyncState =
  | Readonly<{ status: 'syncing'; attempt: number }>
  | Readonly<{ status: 'ready' }>
  | Readonly<{ status: 'failed'; attempt: number; message: string }>;

/**
 * Renders the signed-in app only once the caller's user row exists, so queries below it never
 * run for an unknown user. Until then it shows a loading state, and on failure an error with
 * a retry.
 */
export const CurrentUserGate = ({ children }: CurrentUserGateProps) => {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);
  const [sync, setSync] = useState<SyncState>({ status: 'syncing', attempt: 0 });
  const attempt = sync.status === 'ready' ? -1 : sync.attempt;

  useEffect(() => {
    if (!isAuthenticated || attempt < 0) return;
    ensureCurrent({}).then(
      () => {
        setSync({ status: 'ready' });
      },
      (error: unknown) => {
        setSync({ status: 'failed', attempt, message: toErrorMessage(error) });
      },
    );
  }, [isAuthenticated, attempt, ensureCurrent]);

  const state: AccountState =
    isLoading || (isAuthenticated && sync.status === 'syncing')
      ? { status: 'loading' }
      : !isAuthenticated
        ? { status: 'signed-out' }
        : sync.status === 'failed'
          ? {
              status: 'failed',
              message: sync.message,
              onRetry: () => {
                setSync({ status: 'syncing', attempt: sync.attempt + 1 });
              },
            }
          : { status: 'ready' };

  return state.status === 'ready' ? children : <AccountStatus state={state} />;
};
