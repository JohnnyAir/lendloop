import type { Metadata } from 'next';
import { Welcome } from '@/features/account/welcome';

export const metadata: Metadata = { title: 'Dashboard' };

const DashboardPage = () => (
  <section className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-10 sm:px-6">
    <Welcome />
    <p className="text-muted-foreground">Borrow what you need. Lend what you don&apos;t.</p>
  </section>
);

export default DashboardPage;
