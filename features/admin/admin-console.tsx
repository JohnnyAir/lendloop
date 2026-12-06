'use client';

import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminAutomation } from './admin-automation';
import { AdminListings } from './admin-listings';
import { AdminLoans } from './admin-loans';
import { AdminUsers } from './admin-users';

/**
 * Loans, listings, users and automation problems for admins. A non-admin sees a notice instead of tabs whose
 * queries the server would refuse; the server checks the role on every admin call either way.
 */
export const AdminConsole = () => {
  const current = useQuery(api.users.getCurrent);
  if (current === undefined) {
    return (
      <div role="status" aria-label="Loading admin tools">
        <Skeleton className="h-9 w-64" />
      </div>
    );
  }
  if (current.role !== 'admin') {
    return (
      <p className="text-muted-foreground">
        Only admins can use this page. Ask an admin if you need help with a listing or a loan.
      </p>
    );
  }
  return (
    <Tabs defaultValue="loans">
      <TabsList>
        <TabsTrigger value="loans">Loans</TabsTrigger>
        <TabsTrigger value="listings">Listings</TabsTrigger>
        <TabsTrigger value="users">Users</TabsTrigger>
        <TabsTrigger value="automation">Automation</TabsTrigger>
      </TabsList>
      <TabsContent value="loans" className="pt-4">
        <AdminLoans />
      </TabsContent>
      <TabsContent value="listings" className="pt-4">
        <AdminListings />
      </TabsContent>
      <TabsContent value="users" className="pt-4">
        <AdminUsers />
      </TabsContent>
      <TabsContent value="automation" className="pt-4">
        <AdminAutomation />
      </TabsContent>
    </Tabs>
  );
};
