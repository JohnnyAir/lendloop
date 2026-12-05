import { ConvexError } from 'convex/values';
import { describe, expect, test } from 'vitest';
import { toPublicToolsState } from './public-tools-state';

const DRILL = { name: 'Drill', category: 'power_tools' } as const;

describe('toPublicToolsState', () => {
  test.each([
    ['a pending query', { status: 'pending' }, { status: 'loading' }],
    [
      'a rejected date',
      { status: 'error', error: new ConvexError({ code: 'INVALID_INPUT' }) },
      { status: 'failed', message: 'Some details are not valid. Please check them and try again.' },
    ],
    [
      'a server error with internal text',
      { status: 'error', error: new Error('index by_listing failed') },
      { status: 'failed', message: 'Something went wrong. Please try again.' },
    ],
    [
      'no tools, nothing cut short',
      { status: 'success', data: { tools: [], truncated: false } },
      { status: 'empty' },
    ],
    [
      'no tools in a cut-short scan',
      { status: 'success', data: { tools: [], truncated: true } },
      { status: 'none-checked-free' },
    ],
    [
      'some tools in a cut-short scan',
      { status: 'success', data: { tools: [DRILL], truncated: true } },
      { status: 'ready', tools: [DRILL], truncated: true },
    ],
    [
      'some tools',
      { status: 'success', data: { tools: [DRILL], truncated: false } },
      { status: 'ready', tools: [DRILL], truncated: false },
    ],
  ] as const)('given %s, should return %j', (_label, result, expected) => {
    const actual = toPublicToolsState(result);

    expect(actual).toEqual(expected);
  });
});
