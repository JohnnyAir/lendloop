import { describe, expect, test } from 'vitest';
import { TOOL_DESCRIPTION_MAX, TOOL_NAME_MAX } from '@/convex/model/validators';
import { validateToolForm, type ToolFormValues } from './tool-form';

const VALID: ToolFormValues = {
  name: '  Cordless drill ',
  category: 'power_tools',
  condition: 'good',
  description: 'Two batteries included.',
};

describe('validateToolForm', () => {
  test('given valid values, should return the trimmed fields', () => {
    const actual = validateToolForm(VALID);
    const expected = {
      ok: true,
      fields: {
        name: 'Cordless drill',
        category: 'power_tools',
        condition: 'good',
        description: 'Two batteries included.',
      },
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a name of exactly the maximum length', { name: 'x'.repeat(TOOL_NAME_MAX) }, undefined],
    [
      'a name one character over the maximum',
      { name: 'x'.repeat(TOOL_NAME_MAX + 1) },
      { name: `Use at most ${String(TOOL_NAME_MAX)} characters.` },
    ],
    [
      'a description one character over the maximum',
      { description: 'x'.repeat(TOOL_DESCRIPTION_MAX + 1) },
      { description: `Use at most ${String(TOOL_DESCRIPTION_MAX)} characters.` },
    ],
    ['a blank name', { name: '   ' }, { name: 'Enter a name.' }],
    [
      'a description with a line break',
      { description: 'Line one\nline two' },
      { description: 'Remove line breaks and special characters.' },
    ],
    [
      'no category or condition chosen',
      { category: '', condition: '' },
      { category: 'Choose a category.', condition: 'Choose a condition.' },
    ],
    ['a category that does not exist', { category: 'weapons' }, { category: 'Choose a category.' }],
  ] as const)('given %s, should report %j', (_label, change, expectedErrors) => {
    const result = validateToolForm({ ...VALID, ...change });

    // toEqual treats a key holding undefined as absent, so only the reported errors count.
    const actual = result.ok ? undefined : result.errors;
    const expected = expectedErrors;

    expect(actual).toEqual(expected);
  });
});
