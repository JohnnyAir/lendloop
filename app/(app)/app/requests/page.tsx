import type { Metadata } from 'next';
import { MyRequests } from '@/features/requests/my-requests';

export const metadata: Metadata = { title: 'My requests' };

const RequestsPage = () => (
  <section className="flex w-full flex-col gap-6 px-4 py-6 lg:px-6">
    <div className="flex flex-col gap-1">
      <h1 className="text-2xl font-semibold tracking-tight">My requests</h1>
      <p className="text-muted-foreground">The tools you have asked to borrow, and your loans.</p>
    </div>
    <MyRequests />
  </section>
);

export default RequestsPage;
