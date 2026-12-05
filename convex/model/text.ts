// Control characters (C0, including CR and LF, DEL and C1) and the Unicode line separators.
// Rejecting them keeps user text from breaking out of a mail header or a log line.
const CONTROL_CHARACTERS = /[\p{Cc}\u2028\u2029]/u;

/** True when the text has a control character or a Unicode line separator. */
export const hasControlCharacters = (value: string): boolean => CONTROL_CHARACTERS.test(value);

/**
 * Trimmed single-line text, or null when it is empty, longer than `max` UTF-16 code units or has a
 * control character.
 */
export const parseText = (value: string | undefined, { max }: Readonly<{ max: number }>) => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' || trimmed.length > max || hasControlCharacters(trimmed) ? null : trimmed;
};
