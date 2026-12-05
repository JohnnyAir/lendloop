'use client';

import { GeistSans } from 'geist/font/sans';
import { StatusMessage } from '@/components/status-message';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import './globals.css';

type GlobalErrorProps = Readonly<{ reset: () => void }>;

/** Replaces the root layout when it fails, so it renders its own document. */
const GlobalError = ({ reset }: GlobalErrorProps) => (
  <html lang="en">
    <body className={cn(GeistSans.variable, 'flex min-h-svh flex-col font-sans antialiased')}>
      <StatusMessage
        title="Something went wrong"
        description="LendLoop could not load. Please try again."
        action={
          <Button variant="outline" onClick={reset}>
            Try again
          </Button>
        }
      />
    </body>
  </html>
);

export default GlobalError;
