'use client';

import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { appError } from '@/convex/model/errors';
import { isAdminRole } from '@/convex/model/users';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminAutomation } from './admin-automation';
import { AdminListings } from './admin-listings';
import { AdminLoans } from './admin-loans';
import { AdminUsers } from './admin-users';

/**
 * Loans, listings, users and automation problems for admins. A non-admin never gets the tabs;
 * the server checks the role on every admin call either way.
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
  // The page's server guard turns non-admins away, so this is reached only if the role changes
  // while the page is open. Throw to the error page rather than render the tabs.
  if (!isAdminRole(current.role)) throw appError('FORBIDDEN');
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
