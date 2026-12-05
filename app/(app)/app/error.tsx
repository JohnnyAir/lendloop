'use client';

import { StatusMessage } from '@/components/status-message';
import { Button } from '@/components/ui/button';
import { toErrorMessage } from '@/lib/app-error';

type SignedInErrorProps = Readonly<{ error: Error & { digest?: string }; reset: () => void }>;

/**
 * Shown when a signed-in view's data fails to load. Only the stable code's friendly message
 * is shown, never server text.
 */
const SignedInError = ({ error, reset }: SignedInErrorProps) => (
  <StatusMessage
    title="We couldn't load this page"
    description={toErrorMessage(error)}
    action={
      <Button variant="outline" onClick={reset}>
        Try again
      </Button>
    }
  />
);

export default SignedInError;
