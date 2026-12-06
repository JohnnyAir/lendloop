import type { FunctionReturnType } from 'convex/server';
import { PencilIcon, Trash2Icon } from 'lucide-react';
import type { api } from '@/convex/_generated/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { BorrowDialog } from '@/features/requests/borrow-dialog';
import { AVAILABILITY_BADGES } from './availability';
import { CATEGORY_LABELS } from './categories';
import { CONDITION_LABELS } from './conditions';
import { DeleteToolDialog } from './delete-tool-dialog';
import type { ListState } from '@/features/lists/list-state';
import { LoadMoreButton } from '@/features/lists/load-more-button';
import { ToolFormSheet } from './tool-form-sheet';

export type ListedTool = FunctionReturnType<typeof api.tools.list>['page'][number];

const SKELETON_KEYS = ['a', 'b', 'c', 'd', 'e', 'f'] as const;

/** Edit and delete controls, shown only on the caller's own listings. */
const OwnerActions = ({ tool }: Readonly<{ tool: ListedTool }>) => (
  <div className="flex gap-1">
    <ToolFormSheet
      tool={tool}
      trigger={
        <Button variant="ghost" size="icon" aria-label={`Edit ${tool.name}`}>
          <PencilIcon />
        </Button>
      }
    />
    <DeleteToolDialog
      toolId={tool.toolId}
      name={tool.name}
      trigger={
        <Button variant="ghost" size="icon" aria-label={`Remove ${tool.name}`}>
          <Trash2Icon />
        </Button>
      }
    />
  </div>
);

const ToolCard = ({ tool }: Readonly<{ tool: ListedTool }>) => {
  const availability = AVAILABILITY_BADGES[tool.availability];
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base">{tool.name}</CardTitle>
        <CardDescription>
          {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
        </CardDescription>
        {tool.isMine && (
          <CardAction>
            <OwnerActions tool={tool} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex-1 text-sm text-muted-foreground">{tool.description}</CardContent>
      <CardFooter className="flex flex-col items-stretch gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
          {tool.isMine ? 'Your listing' : `Lender: ${tool.owner.firstName}`}
          {tool.owner.isTrustedLender && <Badge variant="outline">Trusted Lender</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={availability.variant}>{availability.label}</Badge>
          {!tool.isMine && (
            <BorrowDialog
              toolId={tool.toolId}
              name={tool.name}
              trigger={
                <Button size="sm" className="ml-auto">
                  Borrow<span className="sr-only"> {tool.name}</span>
                </Button>
              }
            />
          )}
        </div>
      </CardFooter>
    </Card>
  );
};

type ToolGridProps = Readonly<{
  state: ListState<ListedTool>;
  onLoadMore: () => void;
  /** Shown when nothing is listed; say so when filters are the reason. */
  emptyMessage?: string;
}>;

/** Every listed tool as a card with its availability. Pure display of the list state. */
export const ToolGrid = ({
  state,
  onLoadMore,
  emptyMessage = 'No tools are listed here yet.',
}: ToolGridProps) => {
  switch (state.status) {
    case 'loading':
      return (
        <div
          role="status"
          aria-label="Loading tools"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-44 w-full" />
          ))}
        </div>
      );
    case 'empty':
      return <p className="text-sm text-muted-foreground">{emptyMessage}</p>;
    case 'ready':
      return (
        <div className="flex flex-col items-center gap-6">
          <ul className="grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {state.items.map((tool) => (
              <li key={tool.toolId}>
                <ToolCard tool={tool} />
              </li>
            ))}
          </ul>
          <LoadMoreButton more={state.more} onLoadMore={onLoadMore} />
        </div>
      );
  }
};
