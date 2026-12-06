'use client';

import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { useConvexAuth, useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { SiteShell } from '@/components/site-shell';
import { toErrorMessage } from '@/lib/app-error';
import { AccountStatus } from './account-status';
import {
  INITIAL_SYNC,
  retrySync,
  toAccountState,
  toPendingAttempt,
  type SyncState,
} from './account-state';

type CurrentUserGateProps = Readonly<{ children: ReactNode }>;

const AccountSync = ({ children }: CurrentUserGateProps) => {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);
  const [sync, setSync] = useState<SyncState>(INITIAL_SYNC);
  const pendingAttempt = toPendingAttempt(sync);

  useEffect(() => {
    if (!isAuthenticated || pendingAttempt === undefined) return;
    ensureCurrent({}).then(
      () => {
        setSync({ status: 'ready' });
      },
      (error: unknown) => {
        setSync({ status: 'failed', attempt: pendingAttempt, message: toErrorMessage(error) });
      },
    );
  }, [isAuthenticated, pendingAttempt, ensureCurrent]);

  const state = toAccountState({
    isLoading,
    isAuthenticated,
    sync,
    onRetry: () => {
      setSync(retrySync);
    },
  });

  // Until ready, the site frame stays, so a stuck user can still reach sign-out in its header.
  return state.status === 'ready' ? (
    children
  ) : (
    <SiteShell>
      <AccountStatus state={state} />
    </SiteShell>
  );
};

/**
 * Renders the signed-in app only once the caller's user row exists, so queries below it never
 * run for an unknown user. Until then it shows a loading state, and on failure an error with
 * a retry. Keyed on the Clerk user, so switching accounts starts a fresh sync.
 */
export const CurrentUserGate = ({ children }: CurrentUserGateProps) => {
  const { userId } = useAuth();
  return <AccountSync key={userId ?? 'signed-out'}>{children}</AccountSync>;
};
