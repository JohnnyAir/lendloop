// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { LoadMoreButton } from './load-more-button';

afterEach(cleanup);

describe('LoadMoreButton', () => {
  test.each([
    ['available', { label: 'Show more', disabled: false, calls: 1 }],
    ['loading', { label: 'Loading…', disabled: true, calls: 0 }],
    ['none', { label: undefined, disabled: undefined, calls: 0 }],
  ] as const)('given more %s, should render %j', (more, expected) => {
    const onLoadMore = vi.fn();
    render(<LoadMoreButton more={more} onLoadMore={onLoadMore} />);
    const button = screen.queryByRole('button');
    button?.click();

    const actual = {
      label: button?.textContent,
      disabled: button?.hasAttribute('disabled'),
      calls: onLoadMore.mock.calls.length,
    };

    expect(actual).toEqual(expected);
  });
});
