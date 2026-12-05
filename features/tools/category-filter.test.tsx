// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { CategoryFilter } from './category-filter';

afterEach(cleanup);

describe('CategoryFilter', () => {
  test.each([
    ['all categories', undefined, 'Garden', [['garden']]],
    ['garden', 'garden', 'All', [[undefined]]],
    ['garden', 'garden', 'Garden', []],
  ] as const)(
    'given %s chosen and %s clicked, should report %j',
    (_label, value, clicked, expected) => {
      const onChange = vi.fn();
      render(<CategoryFilter value={value} onChange={onChange} />);
      fireEvent.click(screen.getByRole('radio', { name: clicked }));

      const actual = onChange.mock.calls;

      expect(actual).toEqual(expected);
    },
  );
});
