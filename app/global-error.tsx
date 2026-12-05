'use client';

import './globals.css';

type GlobalErrorProps = Readonly<{ reset: () => void }>;

/** Replaces the root layout when it fails, so it renders its own document. */
const GlobalError = ({ reset }: GlobalErrorProps) => (
  <html lang="en">
    <body className="flex min-h-svh flex-col items-center justify-center gap-3 p-4 text-center font-sans">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-muted-foreground">LendLoop could not load. Please try again.</p>
      <button
        type="button"
        onClick={reset}
        className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent"
      >
        Try again
      </button>
    </body>
  </html>
);

export default GlobalError;
