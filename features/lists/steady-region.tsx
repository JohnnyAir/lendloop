import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Wraps a steady list. While `refreshing`, the earlier result stays on screen dimmed, marked
 * busy for assistive tech, and inert, so nothing in it can be acted on until the new one lands.
 */
export const SteadyRegion = ({
  refreshing,
  children,
}: Readonly<{ refreshing: boolean; children: ReactNode }>) => (
  <div
    aria-busy={refreshing}
    inert={refreshing}
    className={cn('transition-opacity', refreshing && 'opacity-60')}
  >
    {children}
  </div>
);
