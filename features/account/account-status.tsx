import { StatusMessage } from '@/components/status-message';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export type AccountState =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'signed-out' }>
  | Readonly<{ status: 'failed'; message: string; onRetry: () => void }>
  | Readonly<{ status: 'ready' }>;

type AccountStatusProps = Readonly<{ state: Exclude<AccountState, { status: 'ready' }> }>;

/** What the signed-in area shows while the account is set up, or when that fails. */
export const AccountStatus = ({ state }: AccountStatusProps) => {
  switch (state.status) {
    case 'loading':
      return (
        <div
          role="status"
          aria-label="Loading your account"
          className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-10 sm:px-6"
        >
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-24 w-full" />
        </div>
      );
    case 'signed-out':
      return (
        <StatusMessage
          title="We couldn't confirm your sign-in"
          description="Please sign out and sign in again."
        />
      );
    case 'failed':
      return (
        <StatusMessage
          title="We couldn't set up your account"
          description={state.message}
          action={
            <Button variant="outline" onClick={state.onRetry}>
              Try again
            </Button>
          }
        />
      );
  }
};
