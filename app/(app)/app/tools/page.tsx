import type { Metadata } from 'next';
import { ToolsBrowser } from '@/features/tools/tools-browser';

export const metadata: Metadata = { title: 'Browse tools' };

const ToolsPage = () => (
  <section className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
    <div className="flex flex-col gap-1">
      <h1 className="text-2xl font-semibold tracking-tight">Browse tools</h1>
      <p className="text-muted-foreground">
        Everything your neighbours lend, and whether it is free today.
      </p>
    </div>
    <ToolsBrowser />
  </section>
);

export default ToolsPage;
