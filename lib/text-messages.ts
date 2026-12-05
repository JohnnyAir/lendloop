import type { TextCheck } from '@/convex/model/text';

type TextReason = Extract<TextCheck, { ok: false }>['reason'];

/** Form messages for each `checkText` failure, shared by every form with text fields. */
const TEXT_MESSAGES: Readonly<
  Record<TextReason, (field: Readonly<{ label: string; max: number }>) => string>
> = {
  empty: ({ label }) => `Enter a ${label}.`,
  too_long: ({ max }) => `Use at most ${String(max)} characters.`,
  control_characters: () => 'Remove line breaks and special characters.',
};

/** The message for a failed `checkText`, or undefined when it passed. */
export const textMessage = (check: TextCheck, field: Readonly<{ label: string; max: number }>) =>
  check.ok ? undefined : TEXT_MESSAGES[check.reason](field);
