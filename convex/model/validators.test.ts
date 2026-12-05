import { describe, expect, test } from 'vitest';
import {
  REQUEST_NOTE_MAX,
  TOOL_DESCRIPTION_MAX,
  TOOL_NAME_MAX,
  isCategory,
  isCondition,
  parseRequestNote,
  parseToolDescription,
  parseToolName,
} from './validators.ts';

const PARSERS = [
  ['parseToolName', parseToolName, TOOL_NAME_MAX],
  ['parseToolDescription', parseToolDescription, TOOL_DESCRIPTION_MAX],
] as const;

describe.each(PARSERS)('%s', (_name, parse, max) => {
  test.each([
    ['text with surrounding spaces', '  Cordless drill  ', 'Cordless drill'],
    ['text at the limit', 'a'.repeat(max), 'a'.repeat(max)],
    ['text one over the limit', 'a'.repeat(max + 1), null],
    ['blank text', '   ', null],
    ['no text', undefined, null],
    ['a line feed', 'Drill\nBcc: x@example.com', null],
    ['a carriage return', 'Drill\rBcc: x@example.com', null],
    ['a tab', 'Drill\tset', null],
    ['a NUL character', 'Drill\u0000', null],
    ['a DEL character', 'Drill\u007f', null],
    ['a C1 next-line character', 'Drill\u0085', null],
    ['a Unicode line separator', 'Drill Bcc', null],
    ['accented text', 'Taladro eléctrico', 'Taladro eléctrico'],
  ])('given %s, should return %j', (_label, value, expected) => {
    const actual = parse(value);

    expect(actual).toEqual(expected);
  });
});

describe('isCategory', () => {
  test.each([
    ['power_tools', true],
    ['camping', true],
    ['Power Tools', false],
    ['', false],
  ])('given %j, should return %s', (value, expected) => {
    const actual = isCategory(value);

    expect(actual).toEqual(expected);
  });
});

describe('isCondition', () => {
  test.each([
    ['worn', true],
    ['broken', false],
  ])('given %j, should return %s', (value, expected) => {
    const actual = isCondition(value);

    expect(actual).toEqual(expected);
  });
});

describe('parseRequestNote', () => {
  test.each([
    ['no note', undefined, { ok: true, value: undefined }],
    ['a blank note', '   ', { ok: true, value: undefined }],
    ['a note with surrounding spaces', '  Back by six  ', { ok: true, value: 'Back by six' }],
    [
      'a note at the limit',
      'a'.repeat(REQUEST_NOTE_MAX),
      { ok: true, value: 'a'.repeat(REQUEST_NOTE_MAX) },
    ],
    ['a note one over the limit', 'a'.repeat(REQUEST_NOTE_MAX + 1), { ok: false }],
    ['a note with a header injection', 'Hi\r\nBcc: x@example.com', { ok: false }],
    ['a note with a bidi override', 'Hi\u202e', { ok: false }],
  ])('given %s, should return %j', (_label, value, expected) => {
    const actual = parseRequestNote(value);

    expect(actual).toEqual(expected);
  });
});
