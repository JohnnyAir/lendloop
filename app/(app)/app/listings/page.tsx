import type { Metadata } from 'next';
import { MyListings } from '@/features/listings/my-listings';

export const metadata: Metadata = { title: 'My listings' };

const ListingsPage = () => (
  <section className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
    <div className="flex flex-col gap-1">
      <h1 className="text-2xl font-semibold tracking-tight">My listings</h1>
      <p className="text-muted-foreground">The tools you lend to neighbours.</p>
    </div>
    <MyListings />
  </section>
);

export default ListingsPage;
