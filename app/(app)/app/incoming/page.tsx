import type { Metadata } from 'next';
import { IncomingRequests } from '@/features/requests/incoming-requests';

export const metadata: Metadata = { title: 'Incoming requests' };

const IncomingPage = () => (
  <section className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
    <div className="flex flex-col gap-1">
      <h1 className="text-2xl font-semibold tracking-tight">Incoming requests</h1>
      <p className="text-muted-foreground">
        Neighbours asking to borrow your tools. Approve, decline, and mark loans returned.
      </p>
    </div>
    <IncomingRequests />
  </section>
);

export default IncomingPage;
