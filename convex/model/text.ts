// Control characters (C0, including CR and LF, DEL and C1), the Unicode line separators, and
// bidi embedding, override, isolate and direction marks, and invisible characters (zero-width
// space, word joiner, BOM, tags). The zero-width joiner stays allowed for emoji. Rejecting them keeps user text from breaking out
// of a mail header or a log line, or displaying differently from what is stored.
const CONTROL_CHARACTERS =
  /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c\u200b\u2060\ufeff\u{e0000}-\u{e007f}]/u;

/** True when the text has a control character, a line separator or a bidi control. */
export const hasControlCharacters = (value: string): boolean => CONTROL_CHARACTERS.test(value);

/**
 * Trimmed single-line text, or null when it is empty, longer than `max` UTF-16 code units or has a
 * control character.
 */
export const parseText = (value: string | undefined, { max }: Readonly<{ max: number }>) => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' || trimmed.length > max || hasControlCharacters(trimmed) ? null : trimmed;
};

export type OptionalText =
  Readonly<{ ok: true; value: string | undefined }> | Readonly<{ ok: false }>;

/**
 * Optional single-line text: blank or missing is `undefined`, otherwise the same rules as
 * `parseText`. Invalid text is an error, never treated as missing.
 */
export const parseOptionalText = (
  value: string | undefined,
  { max }: Readonly<{ max: number }>,
): OptionalText => {
  if ((value?.trim() ?? '') === '') return { ok: true, value: undefined };
  const parsed = parseText(value, { max });
  return parsed === null ? { ok: false } : { ok: true, value: parsed };
};
