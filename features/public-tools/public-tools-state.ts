import type { FunctionReturnType } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import { toErrorMessage } from '@/lib/app-error';

type PublicToolsData = FunctionReturnType<typeof api.tools.listPublic>;

export type PublicTool = PublicToolsData['tools'][number];

export type PublicToolsState =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'failed'; message: string }>
  | Readonly<{ status: 'empty' }>
  | Readonly<{ status: 'none-checked-free' }>
  | Readonly<{ status: 'ready'; tools: readonly PublicTool[]; truncated: boolean }>;

export type PublicToolsResult =
  | Readonly<{ status: 'pending' }>
  | Readonly<{ status: 'error'; error: Error }>
  | Readonly<{
      status: 'success';
      data: Readonly<{ tools: readonly PublicTool[]; truncated: PublicToolsData['truncated'] }>;
    }>;

/**
 * What the public tool section shows for a query result. An empty result that was cut short
 * is not "none available": only some tools were checked, and none of those are free.
 */
export const toPublicToolsState = (result: PublicToolsResult): PublicToolsState => {
  switch (result.status) {
    case 'pending':
      return { status: 'loading' };
    case 'error':
      return { status: 'failed', message: toErrorMessage(result.error) };
    case 'success': {
      const { tools, truncated } = result.data;
      if (tools.length > 0) return { status: 'ready', tools, truncated };
      return truncated ? { status: 'none-checked-free' } : { status: 'empty' };
    }
  }
};
