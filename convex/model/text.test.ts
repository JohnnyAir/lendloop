import { describe, expect, test } from 'vitest';
import { checkText, hasControlCharacters, parseOptionalText, parseText } from './text.ts';

describe('hasControlCharacters', () => {
  test.each([
    ['a line feed', 'Drill\nBcc', true],
    ['a carriage return', 'Drill\rBcc', true],
    ['a NUL character', 'Drill\u0000', true],
    ['a C1 next-line character', 'Drill\u0085', true],
    ['a line separator', 'Drill\u2028Bcc', true],
    ['a paragraph separator', 'Drill\u2029Bcc', true],
    ['a left-to-right embedding', 'Drill\u202aabc', true],
    ['a right-to-left override', 'Drill\u202eabc', true],
    ['a left-to-right isolate', 'Drill\u2066abc', true],
    ['a pop directional isolate', 'Drill\u2069abc', true],
    ['a left-to-right mark', 'Drill\u200eabc', true],
    ['a right-to-left mark', 'Drill\u200fabc', true],
    ['an Arabic letter mark', 'Drill\u061cabc', true],
    ['a zero-width space', 'Dr\u200bill', true],
    ['a word joiner', 'Dr\u2060ill', true],
    ['a byte order mark', '\ufeffDrill', true],
    ['a tag character', 'Drill\u{e0041}', true],
    ['plain text', 'Cordless drill', false],
    ['accented text', 'Taladro el\u00e9ctrico', false],
    ['right-to-left script without controls', '\u0645\u062b\u0642\u0627\u0628', false],
    ['an emoji joined with a zero-width joiner', '\u{1f468}\u200d\u{1f527}', false],
  ])('given %s, should return %s', (_label, value, expected) => {
    const actual = hasControlCharacters(value);

    expect(actual).toEqual(expected);
  });
});

describe('parseText', () => {
  test.each([
    ['text with surrounding spaces', '  Drill  ', 'Drill'],
    ['text at the limit', 'abcde', 'abcde'],
    ['text over the limit', 'abcdef', null],
    ['blank text', '  ', null],
    ['no text', undefined, null],
    ['a right-to-left mark', 'Dr\u200fill', null],
  ])('given %s with a limit of 5, should return %j', (_label, value, expected) => {
    const actual = parseText(value, { max: 5 });

    expect(actual).toEqual(expected);
  });
});

describe('parseOptionalText', () => {
  test.each([
    ['no text', undefined, { ok: true, value: undefined }],
    ['blank text', '  ', { ok: true, value: undefined }],
    ['valid text', ' Hi ', { ok: true, value: 'Hi' }],
    ['text over the limit', 'abcdef', { ok: false }],
    ['a zero-width space', 'H\u200bi', { ok: false }],
  ])('given %s with a limit of 5, should return %j', (_label, value, expected) => {
    const actual = parseOptionalText(value, { max: 5 });

    expect(actual).toEqual(expected);
  });
});

describe('checkText', () => {
  test.each([
    ['blank text', '   ', { ok: false, reason: 'empty' }],
    ['text one unit over the limit', 'abcd', { ok: false, reason: 'too_long' }],
    ['text with a line break', 'a\nb', { ok: false, reason: 'control_characters' }],
    ['padded text at the limit', ' abc ', { ok: true, value: 'abc' }],
  ])('given %s, should return %j', (_label, value, expected) => {
    const actual = checkText(value, { max: 3 });

    expect(actual).toEqual(expected);
  });
});
