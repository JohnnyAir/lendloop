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
import { AVAILABILITY_BADGES } from '@/features/tools/availability';
import { CATEGORY_LABELS } from '@/features/tools/categories';
import { CONDITION_LABELS } from '@/features/tools/conditions';
import { DeleteToolDialog } from '@/features/tools/delete-tool-dialog';
import type { ListState } from '@/features/lists/list-state';
import { LoadMoreButton } from '@/features/lists/load-more-button';
import { ToolFormSheet } from '@/features/tools/tool-form-sheet';

export type MyListing = FunctionReturnType<typeof api.tools.listMine>['page'][number];

const SKELETON_KEYS = ['a', 'b', 'c'] as const;

type MyListingsTableProps = Readonly<{ state: ListState<MyListing>; onLoadMore: () => void }>;

/** The caller's listed tools, with edit and remove on each row. Pure display. */
export const MyListingsTable = ({ state, onLoadMore }: MyListingsTableProps) => {
  switch (state.status) {
    case 'loading':
      return (
        <div role="status" aria-label="Loading your listings" className="flex flex-col gap-2">
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-10 w-full" />
          ))}
        </div>
      );
    case 'empty':
      return (
        <p className="text-sm text-muted-foreground">
          You have not listed any tools yet. List one so neighbours can borrow it.
        </p>
      );
    case 'ready':
      return (
        <div className="flex flex-col items-center gap-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Condition</TableHead>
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
                    <TableCell>{CONDITION_LABELS[tool.condition]}</TableCell>
                    <TableCell>
                      <Badge variant={availability.variant}>{availability.label}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        <ToolFormSheet
                          tool={tool}
                          trigger={
                            <Button variant="outline" size="sm">
                              Edit<span className="sr-only"> {tool.name}</span>
                            </Button>
                          }
                        />
                        <DeleteToolDialog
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
