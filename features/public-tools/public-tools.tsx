import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { CATEGORY_LABELS } from '@/features/tools/categories';
import type { PublicToolsState } from './public-tools-state';

const SKELETON_KEYS = ['a', 'b', 'c', 'd', 'e', 'f'] as const;

const Notice = ({ children }: Readonly<{ children: string }>) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

/** The public grid of available tools: name and category only, with every state shown. */
export const PublicTools = ({ state }: Readonly<{ state: PublicToolsState }>) => {
  switch (state.status) {
    case 'loading':
      return (
        <div
          role="status"
          aria-label="Loading available tools"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-24 w-full" />
          ))}
        </div>
      );
    case 'failed':
      return (
        <div role="alert" className="flex flex-col gap-1">
          <p className="font-medium">We couldn&apos;t load the tools right now.</p>
          <Notice>{state.message}</Notice>
        </div>
      );
    case 'empty':
      return <Notice>No tools are available right now. Check back soon.</Notice>;
    case 'none-checked-free':
      return (
        <Notice>
          We could only check some of the listed tools, and none of those are free today. Check back
          soon.
        </Notice>
      );
    case 'ready':
      return (
        <div className="flex flex-col gap-4">
          {state.truncated && <Notice>Showing some of the tools available today.</Notice>}
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {state.tools.map((tool, index) => (
              // Public tools carry no ids by design, and names can repeat; the list never reorders.
              <li key={index}>
                <Card className="h-full">
                  <CardHeader className="gap-3">
                    <CardTitle className="text-base">{tool.name}</CardTitle>
                    <Badge variant="secondary">{CATEGORY_LABELS[tool.category]}</Badge>
                  </CardHeader>
                </Card>
              </li>
            ))}
          </ul>
        </div>
      );
  }
};
