import type { Category } from '@/convex/model/validators';

/** How each tool category is shown to people. */
export const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
  power_tools: 'Power tools',
  hand_tools: 'Hand tools',
  garden: 'Garden',
  kitchen: 'Kitchen',
  camping: 'Camping',
  cleaning: 'Cleaning',
  other: 'Other',
};
