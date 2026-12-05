import type { Category } from '@/convex/model/validators';
import { toErrorMessage } from '@/lib/app-error';

export type PublicTool = Readonly<{ name: string; category: Category }>;

export type PublicToolsState =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'failed'; message: string }>
  | Readonly<{ status: 'empty' }>
  | Readonly<{ status: 'ready'; tools: readonly PublicTool[]; truncated: boolean }>;

export type PublicToolsResult =
  | Readonly<{ status: 'pending' }>
  | Readonly<{ status: 'error'; error: Error }>
  | Readonly<{
      status: 'success';
      data: Readonly<{ tools: readonly PublicTool[]; truncated: boolean }>;
    }>;

/**
 * What the public tool section shows for a query result. An empty result that was cut short
 * is not "none available": it says only some tools were checked.
 */
export const toPublicToolsState = (result: PublicToolsResult): PublicToolsState => {
  switch (result.status) {
    case 'pending':
      return { status: 'loading' };
    case 'error':
      return { status: 'failed', message: toErrorMessage(result.error) };
    case 'success': {
      const { tools, truncated } = result.data;
      return tools.length === 0 && !truncated
        ? { status: 'empty' }
        : { status: 'ready', tools, truncated };
    }
  }
};
