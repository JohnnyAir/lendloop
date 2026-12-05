'use client';

import { useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { toErrorMessage } from '@/lib/app-error';

type Saving =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'saving' }>
  | Readonly<{ status: 'failed'; message: string }>;

type TrustedLenderButtonProps = Readonly<{
  userId: Id<'users'>;
  firstName: string;
  isTrustedLender: boolean;
}>;

/** Marks a user a Trusted Lender, or clears the mark. The server checks the caller is admin. */
export const TrustedLenderButton = ({
  userId,
  firstName,
  isTrustedLender,
}: TrustedLenderButtonProps) => {
  const setTrustedLender = useMutation(api.admin.setTrustedLender);
  const [saving, setSaving] = useState<Saving>({ status: 'idle' });

  const label = isTrustedLender ? 'Remove Trusted Lender' : 'Mark Trusted Lender';

  const toggle = () => {
    if (saving.status === 'saving') return;
    setSaving({ status: 'saving' });
    setTrustedLender({ userId, trusted: !isTrustedLender }).then(
      () => {
        setSaving({ status: 'idle' });
      },
      (error: unknown) => {
        setSaving({ status: 'failed', message: toErrorMessage(error) });
      },
    );
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        size="sm"
        aria-label={`${label} for ${firstName}`}
        disabled={saving.status === 'saving'}
        onClick={toggle}
      >
        {label}
      </Button>
      {saving.status === 'failed' && (
        <p role="alert" className="text-sm text-destructive">
          {saving.message}
        </p>
      )}
    </div>
  );
};
