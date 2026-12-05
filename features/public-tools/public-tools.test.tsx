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
  test('given available tools, should list each name with its category label and no notice', () => {
    render(<PublicTools state={READY} />);

    const actual = {
      items: screen.getAllByRole('listitem').map((item) => item.textContent),
      notice: screen.queryByText(/Showing some/) !== null,
    };
    const expected = { items: ['Cordless drillPower tools', 'TentCamping'], notice: false };

    expect(actual).toEqual(expected);
  });

  test('given tools from a cut-short scan, should say only some tools are shown', () => {
    render(<PublicTools state={{ ...READY, truncated: true }} />);

    const actual = screen.queryByText('Showing some of the tools available today.') !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given a cut-short scan with nothing free, should say so without an empty list', () => {
    render(<PublicTools state={{ status: 'none-checked-free' }} />);

    const actual = {
      notice: screen.queryByText(/none of those are free today/) !== null,
      items: screen.queryAllByRole('listitem').length,
    };
    const expected = { notice: true, items: 0 };

    expect(actual).toEqual(expected);
  });

  test('given the loading state, should announce a labelled status', () => {
    render(<PublicTools state={{ status: 'loading' }} />);

    const actual = screen.queryByRole('status', { name: 'Loading available tools' }) !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given the failed state, should announce the heading and the message', () => {
    render(<PublicTools state={{ status: 'failed', message: 'Something went wrong.' }} />);

    const actual = screen.getByRole('alert').textContent;
    const expected = "We couldn't load the tools right now.Something went wrong.";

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
    ['none-checked-free', { status: 'none-checked-free' }],
  ] as const)('given the %s state, should have no axe violations', async (_label, state) => {
    const { container } = render(<PublicTools state={state} />);

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
