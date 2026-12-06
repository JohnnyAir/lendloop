// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { CategoryFilter } from './category-filter';
import { stubJsdomLayout } from '@/lib/jsdom.test-helpers';

stubJsdomLayout();

afterEach(cleanup);

const open = () => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Filter by category' }));
};

describe('CategoryFilter', () => {
  test.each([
    ['all categories', undefined, 'Garden', [['garden']]],
    ['garden', 'garden', 'All categories', [[undefined]]],
    ['garden', 'garden', 'Garden', []],
  ] as const)(
    'given %s chosen and %s picked, should report %j',
    (_label, value, picked, expected) => {
      const onChange = vi.fn();
      render(<CategoryFilter value={value} onChange={onChange} />);
      open();
      fireEvent.click(screen.getByRole('option', { name: picked }));

      const actual = onChange.mock.calls;

      expect(actual).toEqual(expected);
    },
  );

  test('given a search, should list only the matching categories', () => {
    render(<CategoryFilter value={undefined} onChange={vi.fn()} />);
    open();
    fireEvent.change(screen.getByPlaceholderText('Search categories…'), {
      target: { value: 'tools' },
    });

    const actual = screen.getAllByRole('option').map((option) => option.textContent);
    const expected = ['Power tools', 'Hand tools'];

    expect(actual).toEqual(expected);
  });

  test('given garden chosen, should name it on the button', () => {
    render(<CategoryFilter value="garden" onChange={vi.fn()} />);

    const actual = screen.getByRole('combobox', { name: 'Filter by category' }).textContent;
    const expected = 'Garden';

    expect(actual).toEqual(expected);
  });
});
