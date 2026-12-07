import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isCurrentUserAdmin } from '@/features/admin/admin-access';
import { AdminConsole } from '@/features/admin/admin-console';

export const metadata: Metadata = { title: 'Admin' };

/**
 * Admins only: anyone else gets the 404 page, so the route does not reveal an admin area.
 * Convex still checks the role on every admin call; this only keeps the page itself out of view.
 */
const AdminPage = async () => {
  if (!(await isCurrentUserAdmin())) notFound();
  return (
    <section className="flex w-full flex-col gap-6 px-4 py-6 lg:px-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="text-muted-foreground">
          Oversee loans, remove listings and mark Trusted Lenders.
        </p>
      </div>
      <AdminConsole />
    </section>
  );
};

export default AdminPage;
