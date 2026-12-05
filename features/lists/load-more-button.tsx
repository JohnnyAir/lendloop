import { Button } from '@/components/ui/button';
import type { ListState } from './list-state';

type More = Extract<ListState<unknown>, { status: 'ready' }>['more'];

/** Loads the next page of a list; hidden once everything is shown. */
export const LoadMoreButton = ({
  more,
  onLoadMore,
}: Readonly<{ more: More; onLoadMore: () => void }>) =>
  more === 'none' ? null : (
    <Button variant="outline" disabled={more === 'loading'} onClick={onLoadMore}>
      {more === 'loading' ? 'Loading…' : 'Show more'}
    </Button>
  );
