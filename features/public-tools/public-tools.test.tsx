// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import { PublicTools } from './public-tools';
import type { PublicToolsState } from './public-tools-state';

afterEach(cleanup);

const READY: PublicToolsState = {
  status: 'ready',
  tools: [
    { name: 'Cordless drill', category: 'power_tools' },
    { name: 'Tent', category: 'camping' },
  ],
  truncated: false,
};

describe('PublicTools', () => {
  test('given available tools, should list each name with its category label', () => {
    render(<PublicTools state={READY} />);

    const actual = screen.getAllByRole('listitem').map((item) => item.textContent);
    const expected = ['Cordless drillPower tools', 'TentCamping'];

    expect(actual).toEqual(expected);
  });

  test('given a cut-short scan, should say only some tools are shown', () => {
    render(<PublicTools state={{ status: 'ready', tools: [], truncated: true }} />);

    const actual = screen.queryByText('Showing some of the tools available today.') !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test.each([
    ['loading', { status: 'loading' }, 'status', 'Loading available tools'],
    ['failed', { status: 'failed', message: 'Something went wrong.' }, 'alert', null],
  ] as const)('given the %s state, should announce it', (_label, state, role, name) => {
    render(<PublicTools state={state} />);

    const element = screen.getByRole(role);

    const actual = { label: element.getAttribute('aria-label') };
    const expected = { label: name };

    expect(actual).toEqual(expected);
  });

  test('given no tools, should say none are available', () => {
    render(<PublicTools state={{ status: 'empty' }} />);

    const actual =
      screen.queryByText('No tools are available right now. Check back soon.') !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test.each([
    ['ready', READY],
    ['loading', { status: 'loading' }],
    ['failed', { status: 'failed', message: 'Something went wrong.' }],
    ['empty', { status: 'empty' }],
  ] as const)('given the %s state, should have no axe violations', async (_label, state) => {
    const { container } = render(<PublicTools state={state} />);

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
