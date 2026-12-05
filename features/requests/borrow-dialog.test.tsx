// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConvexError } from 'convex/values';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { BorrowDialog } from './borrow-dialog';
import { BOOKED_MESSAGE } from './request-form';

const create = vi.hoisted(() => vi.fn<(args: unknown) => Promise<unknown>>());
const query = vi.hoisted(() => vi.fn<(...args: readonly unknown[]) => unknown>());

vi.mock('convex/react', () => ({ useMutation: () => create, useQuery: query }));

const BOOKED = [{ startDate: '2027-01-15', endDate: '2027-01-18' }];

beforeEach(() => {
  // Noon in London on 10 January 2027: the dialog's "today".
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-10T12:00:00Z'));
  query.mockImplementation((_query, args) => (args === 'skip' ? undefined : BOOKED));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  create.mockReset();
  query.mockReset();
});

const open = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Borrow' }));
};

const openDialog = () => {
  render(
    <BorrowDialog
      toolId={'tool_1' as Id<'tools'>}
      name="Cordless drill"
      trigger={<Button>Borrow</Button>}
    />,
  );
  open();
};

const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

const choose = (startDate: string, endDate: string) => {
  type('Start date', startDate);
  type('End date', endDate);
};

const send = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
};

describe('BorrowDialog', () => {
  test('given it is closed, should not ask for bookings', () => {
    render(
      <BorrowDialog
        toolId={'tool_1' as Id<'tools'>}
        name="Cordless drill"
        trigger={<Button>Borrow</Button>}
      />,
    );

    const actual = query.mock.calls.map(([, args]) => args);
    const expected = ['skip'];

    expect(actual).toEqual(expected);
  });

  test('given it opens, should ask for this tool’s bookings from today and list them', () => {
    openDialog();

    const lastCall = query.mock.calls.at(-1) ?? [];
    const actual = {
      query: getFunctionName(lastCall[0] as typeof api.requests.bookedRanges),
      args: lastCall[1],
      booked: screen.getAllByRole('listitem').map((item) => item.textContent),
    };
    const expected = {
      query: 'requests:bookedRanges',
      args: { toolId: 'tool_1', asOf: '2027-01-10' },
      booked: ['15 Jan 2027 – 18 Jan 2027'],
    };

    expect(actual).toEqual(expected);
  });

  test('given dates that overlap a booking, should explain and not send', () => {
    openDialog();
    choose('2027-01-14', '2027-01-15');
    send();

    const actual = {
      alerts: screen.getAllByRole('alert').map((alert) => alert.textContent),
      calls: create.mock.calls.length,
    };
    const expected = { alerts: [BOOKED_MESSAGE], calls: 0 };

    expect(actual).toEqual(expected);
  });

  test('given a start date in the past, should explain and not send', () => {
    openDialog();
    choose('2027-01-09', '2027-01-11');
    send();

    const actual = {
      alerts: screen.getAllByRole('alert').map((alert) => alert.textContent),
      calls: create.mock.calls.length,
    };
    const expected = { alerts: ['The start date cannot be in the past.'], calls: 0 };

    expect(actual).toEqual(expected);
  });

  test('given free dates sent twice quickly, should send one request and confirm it', async () => {
    create.mockResolvedValue('request_1');
    openDialog();
    choose('2027-01-11', '2027-01-12');
    type('Note for the lender (optional)', '  For a shelf ');
    send();
    fireEvent.click(screen.getByRole('button', { name: 'Sending…' }));

    const confirmation = await screen.findByText(/Request sent/u);
    const actual = {
      calls: create.mock.calls,
      link: confirmation.querySelector('a')?.getAttribute('href'),
    };
    const expected = {
      calls: [
        [{ toolId: 'tool_1', startDate: '2027-01-11', endDate: '2027-01-12', note: 'For a shelf' }],
      ],
      link: '/app/requests',
    };

    expect(actual).toEqual(expected);
  });

  test('given the server finds the dates taken, should explain and keep the form', async () => {
    create.mockRejectedValue(new ConvexError({ code: 'UNAVAILABLE' }));
    openDialog();
    choose('2027-01-11', '2027-01-12');
    send();

    const actual = {
      message: (await screen.findByRole('alert')).textContent,
      start: screen.getByLabelText<HTMLInputElement>('Start date').value,
    };
    const expected = {
      message: 'The tool is already booked for some of those dates. Please choose other dates.',
      start: '2027-01-11',
    };

    expect(actual).toEqual(expected);
  });

  test('given a sent request, should reopen with an empty form', async () => {
    create.mockResolvedValue('request_1');
    openDialog();
    choose('2027-01-11', '2027-01-12');
    send();
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    open();

    const actual = screen.getByLabelText<HTMLInputElement>('Start date').value;
    const expected = '';

    expect(actual).toEqual(expected);
  });

  test('given a request still sending when the dialog is closed and reopened, should not send again', () => {
    create.mockReturnValue(new Promise(() => undefined));
    openDialog();
    choose('2027-01-11', '2027-01-12');
    send();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    open();

    const actual = {
      disabled: screen.getByRole<HTMLButtonElement>('button', { name: 'Sending…' }).disabled,
      calls: create.mock.calls.length,
    };
    const expected = { disabled: true, calls: 1 };

    expect(actual).toEqual(expected);
  });

  test('given a request that fails after the dialog was closed, should show the failure on reopen', async () => {
    const reject = vi.fn<(error: unknown) => void>();
    create.mockReturnValue(
      new Promise((_resolve, rejectWith) => {
        reject.mockImplementation(rejectWith);
      }),
    );
    openDialog();
    choose('2027-01-11', '2027-01-12');
    send();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await act(async () => {
      reject(new ConvexError({ code: 'UNAVAILABLE' }));
      await Promise.resolve();
    });
    open();

    const actual = {
      message: screen.getByRole('alert').textContent,
      start: screen.getByLabelText<HTMLInputElement>('Start date').value,
    };
    const expected = {
      message: 'The tool is already booked for some of those dates. Please choose other dates.',
      start: '2027-01-11',
    };

    expect(actual).toEqual(expected);
  });

  test('given the form submitted twice, as by pressing Enter, should send one request', () => {
    create.mockReturnValue(new Promise(() => undefined));
    openDialog();
    choose('2027-01-11', '2027-01-12');
    const form = screen.getByRole('button', { name: 'Send request' }).closest('form');
    if (form === null) throw new Error('Form not found');
    // Enter in a field submits the form even when the button is disabled, so the guard decides.
    fireEvent.submit(form);
    fireEvent.submit(form);

    const actual = create.mock.calls.length;
    const expected = 1;

    expect(actual).toEqual(expected);
  });

  test('given a request that succeeds after the dialog was closed, should confirm it on reopen', async () => {
    const resolve = vi.fn<(value: unknown) => void>();
    create.mockReturnValue(
      new Promise((resolveWith) => {
        resolve.mockImplementation(resolveWith);
      }),
    );
    openDialog();
    choose('2027-01-11', '2027-01-12');
    send();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await act(async () => {
      resolve('request_1');
      await Promise.resolve();
    });
    open();

    const actual = screen.queryByText(/Request sent/u) !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given a failure seen and the dialog closed, should reopen with an empty form', async () => {
    create.mockRejectedValue(new ConvexError({ code: 'UNAVAILABLE' }));
    openDialog();
    choose('2027-01-11', '2027-01-12');
    send();
    await screen.findByRole('alert');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    open();

    const actual = {
      alerts: screen.queryAllByRole('alert').length,
      start: screen.getByLabelText<HTMLInputElement>('Start date').value,
    };
    const expected = { alerts: 0, start: '' };

    expect(actual).toEqual(expected);
  });
});
