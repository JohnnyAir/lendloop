import type { FunctionReturnType } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { AVAILABILITY_BADGES } from '@/features/tools/availability';
import { CATEGORY_LABELS } from '@/features/tools/categories';
import { DeleteToolDialog } from '@/features/tools/delete-tool-dialog';

export type AdminListing = FunctionReturnType<typeof api.tools.list>['page'][number];

const SKELETON_KEYS = ['a', 'b', 'c'] as const;

type AdminListingsTableProps = Readonly<{
  state: ListState<AdminListing>;
  onLoadMore: () => void;
}>;

/** Every listed tool with its lender, and a remove action on each. Pure display. */
export const AdminListingsTable = ({ state, onLoadMore }: AdminListingsTableProps) => {
  switch (state.status) {
    case 'loading':
      return (
        <div role="status" aria-label="Loading listings" className="flex flex-col gap-2">
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-10 w-full" />
          ))}
        </div>
      );
    case 'empty':
      return <p className="text-sm text-muted-foreground">No tools are listed.</p>;
    case 'ready':
      return (
        <div className="flex flex-col items-center gap-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Lender</TableHead>
                <TableHead>Availability</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.items.map((tool) => {
                const availability = AVAILABILITY_BADGES[tool.availability];
                return (
                  <TableRow key={tool.toolId}>
                    <TableCell className="font-medium">{tool.name}</TableCell>
                    <TableCell>{CATEGORY_LABELS[tool.category]}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {tool.owner.firstName}
                        {tool.owner.isTrustedLender && (
                          <Badge variant="outline">Trusted Lender</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={availability.variant}>{availability.label}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <DeleteToolDialog
                          scope="admin"
                          toolId={tool.toolId}
                          name={tool.name}
                          trigger={
                            <Button variant="outline" size="sm">
                              Remove<span className="sr-only"> {tool.name}</span>
                            </Button>
                          }
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <LoadMoreButton more={state.more} onLoadMore={onLoadMore} />
        </div>
      );
  }
};
