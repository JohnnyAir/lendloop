'use client';

import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

/** The dashboard greeting with the caller's name and any admin or Trusted Lender mark. */
export const Welcome = () => {
  const user = useQuery(api.users.getCurrent);
  if (user === undefined) return <Skeleton className="h-9 w-64" aria-label="Loading" />;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.firstName}</h1>
      {user.role === 'admin' && <Badge variant="secondary">Admin</Badge>}
      {user.isTrustedLender && <Badge>Trusted Lender</Badge>}
    </div>
  );
};
