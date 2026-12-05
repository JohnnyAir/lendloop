import { parseText } from './text.ts';

/** Tool categories, in the order the UI lists them. */
export const CATEGORIES = [
  'power_tools',
  'hand_tools',
  'garden',
  'kitchen',
  'camping',
  'cleaning',
  'other',
] as const;

export type Category = (typeof CATEGORIES)[number];

/** Tool conditions, best first. */
export const CONDITIONS = ['new', 'good', 'fair', 'worn'] as const;

export type Condition = (typeof CONDITIONS)[number];

export const TOOL_NAME_MAX = 80;
export const TOOL_DESCRIPTION_MAX = 500;
export const REQUEST_NOTE_MAX = 280;
/** Longest loan, counting the start and end dates. */
export const LOAN_MAX_DAYS = 30;

const CATEGORY_SET: ReadonlySet<string> = new Set(CATEGORIES);
const CONDITION_SET: ReadonlySet<string> = new Set(CONDITIONS);

export const isCategory = (value: string): value is Category => CATEGORY_SET.has(value);

export const isCondition = (value: string): value is Condition => CONDITION_SET.has(value);

/** A trimmed tool name, or null when it is empty, too long or has control characters. */
export const parseToolName = (value: string | undefined): string | null =>
  parseText(value, { max: TOOL_NAME_MAX });

/** A trimmed tool description, or null when it is empty, too long or has control characters. */
export const parseToolDescription = (value: string | undefined): string | null =>
  parseText(value, { max: TOOL_DESCRIPTION_MAX });

/** A trimmed request note, or null when it is empty, too long or has control characters. */
export const parseRequestNote = (value: string | undefined): string | null =>
  parseText(value, { max: REQUEST_NOTE_MAX });
