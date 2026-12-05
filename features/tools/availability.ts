import type { Availability } from '@/convex/model/requests';

/** How each availability is shown, and the badge style that signals it. */
export const AVAILABILITY_BADGES: Readonly<
  Record<
    Availability,
    Readonly<{ label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }>
  >
> = {
  available: { label: 'Available', variant: 'default' },
  on_loan: { label: 'On loan', variant: 'secondary' },
  overdue: { label: 'Overdue', variant: 'destructive' },
  removed: { label: 'Removed', variant: 'outline' },
};
