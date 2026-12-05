import type { ReactNode } from 'react';

type StatusMessageProps = Readonly<{
  title: string;
  description: string;
  action?: ReactNode;
}>;

/** A centred title, explanation and optional action, for not-found and error pages. */
export const StatusMessage = ({ title, description, action }: StatusMessageProps) => (
  <section className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-4 py-24 text-center">
    <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    <p className="text-muted-foreground">{description}</p>
    {action}
  </section>
);
