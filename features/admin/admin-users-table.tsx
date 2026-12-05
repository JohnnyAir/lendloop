import type { FunctionReturnType } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { ListState } from '@/features/lists/list-state';
import { LoadMoreButton } from '@/features/lists/load-more-button';
import { TrustedLenderButton } from './trusted-lender-button';

export type AdminUser = FunctionReturnType<typeof api.admin.listUsers>['page'][number];

const ROLE_LABELS: Readonly<Record<AdminUser['role'], string>> = { user: 'User', admin: 'Admin' };

const SKELETON_KEYS = ['a', 'b', 'c'] as const;

type AdminUsersTableProps = Readonly<{ state: ListState<AdminUser>; onLoadMore: () => void }>;

/** Every user with their role and Trusted Lender mark, and a toggle for the mark. */
export const AdminUsersTable = ({ state, onLoadMore }: AdminUsersTableProps) => {
  switch (state.status) {
    case 'loading':
      return (
        <div role="status" aria-label="Loading users" className="flex flex-col gap-2">
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-10 w-full" />
          ))}
        </div>
      );
    case 'empty':
      return <p className="text-sm text-muted-foreground">No users yet.</p>;
    case 'ready':
      return (
        <div className="flex flex-col items-center gap-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Trusted Lender</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.items.map((user) => (
                <TableRow key={user.userId}>
                  <TableCell className="font-medium">{user.firstName}</TableCell>
                  <TableCell>{ROLE_LABELS[user.role]}</TableCell>
                  <TableCell>
                    {user.isTrustedLender ? <Badge variant="outline">Trusted Lender</Badge> : 'No'}
                  </TableCell>
                  <TableCell>
                    <TrustedLenderButton
                      userId={user.userId}
                      firstName={user.firstName}
                      isTrustedLender={user.isTrustedLender}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <LoadMoreButton more={state.more} onLoadMore={onLoadMore} />
        </div>
      );
  }
};
