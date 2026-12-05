import type { Metadata } from 'next';
import { AdminConsole } from '@/features/admin/admin-console';

export const metadata: Metadata = { title: 'Admin' };

const AdminPage = () => (
  <section className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
    <div className="flex flex-col gap-1">
      <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
      <p className="text-muted-foreground">
        Oversee loans, remove listings and mark Trusted Lenders.
      </p>
    </div>
    <AdminConsole />
  </section>
);

export default AdminPage;
