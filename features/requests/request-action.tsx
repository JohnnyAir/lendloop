'use client';

import { useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { toErrorMessage } from '@/lib/app-error';
import type { RequestActionName } from './actions';

const ACTIONS = {
  approve: { mutation: api.requests.approve, label: 'Approve', busy: 'Approving…' },
  decline: { mutation: api.requests.decline, label: 'Decline', busy: 'Declining…' },
  cancel: { mutation: api.requests.cancel, label: 'Cancel request', busy: 'Cancelling…' },
  markReturned: { mutation: api.requests.markReturned, label: 'Mark returned', busy: 'Saving…' },
} as const satisfies Record<RequestActionName, unknown>;

type Run =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'running' }>
  | Readonly<{ status: 'failed'; message: string }>;

type RequestActionProps = Readonly<{
  action: RequestActionName;
  requestId: Id<'borrowRequests'>;
  /** Names the request for screen readers, as rows repeat the same buttons. */
  toolName: string;
  variant?: 'default' | 'outline';
}>;

/**
 * One button that moves a request on. The server decides who may do it; once it succeeds the
 * row's new status replaces the button, and a failure is shown beside it.
 */
export const RequestAction = ({
  action,
  requestId,
  toolName,
  variant = 'outline',
}: RequestActionProps) => {
  const { mutation, label, busy } = ACTIONS[action];
  const run = useMutation(mutation);
  const [state, setState] = useState<Run>({ status: 'idle' });

  const start = () => {
    if (state.status === 'running') return;
    setState({ status: 'running' });
    run({ requestId }).then(
      () => {
        setState({ status: 'idle' });
      },
      (error: unknown) => {
        setState({ status: 'failed', message: toErrorMessage(error) });
      },
    );
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant={variant} disabled={state.status === 'running'} onClick={start}>
        {state.status === 'running' ? busy : label}
        <span className="sr-only"> {toolName}</span>
      </Button>
      {state.status === 'failed' && (
        <p role="alert" className="max-w-56 text-right text-xs text-destructive">
          {state.message}
        </p>
      )}
    </div>
  );
};
