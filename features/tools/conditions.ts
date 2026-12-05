import type { Condition } from '@/convex/model/validators';

/** How each tool condition is shown to people. */
export const CONDITION_LABELS: Readonly<Record<Condition, string>> = {
  new: 'New',
  good: 'Good',
  fair: 'Fair',
  worn: 'Worn',
};
