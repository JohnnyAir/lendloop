'use client';

import { SiteShell } from '@/components/site-shell';
import { StatusMessage } from '@/components/status-message';
import { Button } from '@/components/ui/button';

type ErrorPageProps = Readonly<{ error: Error & { digest?: string }; reset: () => void }>;

// The error message is never shown: in production it is replaced by a generic one, and the
// digest is the only safe reference to the server log entry.
const ErrorPage = ({ error, reset }: ErrorPageProps) => (
  <SiteShell>
    <StatusMessage
      title="Something went wrong"
      description={
        error.digest === undefined
          ? 'Please try again.'
          : `Please try again. If it keeps happening, quote reference ${error.digest}.`
      }
      action={
        <Button variant="outline" onClick={reset}>
          Try again
        </Button>
      }
    />
  </SiteShell>
);

export default ErrorPage;
