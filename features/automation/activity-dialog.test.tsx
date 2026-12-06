// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getFunctionName } from 'convex/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import type { Activity } from '@/convex/model/activity';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import { ActivityDialog, ActivityTimeline } from './activity-dialog';

const query = vi.hoisted(() => vi.fn<(...args: readonly unknown[]) => unknown>());

vi.mock('convex/react', () => ({ useQuery: query }));

// Radix measures the tooltip with ResizeObserver, which jsdom does not provide.
// A function declaration, unlike an arrow function, can be called with `new`.
const ResizeObserverStub = function ResizeObserverStub() {
  return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
};
vi.stubGlobal('ResizeObserver', ResizeObserverStub);

afterEach(() => {
  cleanup();
  query.mockReset();
});

const NOW = Date.parse('2027-01-10T12:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const ACTIVITY: readonly Activity[] = [
  {
    activityId: 'event_3',
    notice: { kind: 'overdue_reminder', date: '2027-01-10' },
    delivery: { status: 'claimed', at: NOW - 2 * HOUR, leaseUntil: NOW - HOUR },
  },
  {
    activityId: 'event_2',
    notice: { kind: 'overdue_reminder', date: '2027-01-08' },
    delivery: { status: 'delivered', at: NOW - 2 * DAY },
  },
  {
    activityId: 'event_1',
    notice: { kind: 'request_notification', event: { status: 'approved' }, recipient: 'borrower' },
    delivery: { status: 'failed', at: NOW - 5 * DAY },
  },
];

describe('ActivityTimeline', () => {
  test('given activity, should list each outcome with how long ago, unconfirmed and failed included', () => {
    render(<ActivityTimeline activity={{ entries: ACTIVITY, truncated: false }} now={NOW} />);

    const actual = screen.getAllByRole('listitem').map((item) => item.textContent);
    const expected = [
      'Reminder not confirmed · 1 hour ago',
      'Reminder sent · 2 days ago',
      'Borrower notification failed · 5 days ago',
    ];

    expect(actual).toEqual(expected);
  });

  test('given activity, should give each time its exact stored timestamp', () => {
    render(<ActivityTimeline activity={{ entries: ACTIVITY, truncated: false }} now={NOW} />);

    const actual = screen
      .getAllByRole('listitem')
      .map((item) => item.querySelector('time')?.getAttribute('datetime'));
    const expected = [
      new Date(NOW - HOUR).toISOString(),
      new Date(NOW - 2 * DAY).toISOString(),
      new Date(NOW - 5 * DAY).toISOString(),
    ];

    expect(actual).toEqual(expected);
  });

  test('given a time focused, should show the absolute time in a tooltip', async () => {
    render(
      <ActivityTimeline activity={{ entries: ACTIVITY.slice(1, 2), truncated: false }} now={NOW} />,
    );
    fireEvent.focus(screen.getByText('2 days ago'));

    const actual = (await screen.findByRole('tooltip')).textContent;
    const expected = '8 Jan 2027, 12:00 GMT';

    expect(actual).toEqual(expected);
  });

  test.each([
    ['still loading', undefined, 'Loading activity…'],
    ['empty', { entries: [], truncated: false }, 'No notifications have been sent yet.'],
  ] as const)('given activity %s, should say so', (_label, activity, expected) => {
    render(<ActivityTimeline activity={activity} now={NOW} />);

    const actual = screen.queryByText(expected) !== null;

    expect(actual).toEqual(true);
  });

  test('given older entries left out, should say the list is only the latest ones', () => {
    render(<ActivityTimeline activity={{ entries: ACTIVITY, truncated: true }} now={NOW} />);

    const actual =
      screen.queryByText('Showing the latest 3 entries. Older ones are not shown.') !== null;
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given every entry shown, should not claim any are left out', () => {
    render(<ActivityTimeline activity={{ entries: ACTIVITY, truncated: false }} now={NOW} />);

    const actual = screen.queryByText(/Older ones are not shown/u) !== null;
    const expected = false;

    expect(actual).toEqual(expected);
  });

  test('given activity, should have no detectable accessibility violations', async () => {
    const { container } = render(
      <ActivityTimeline activity={{ entries: ACTIVITY, truncated: false }} now={NOW} />,
    );

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});

describe('ActivityDialog', () => {
  test('given it is closed, should not ask for activity, and once opened should ask for this request', () => {
    query.mockReturnValue(undefined);
    render(
      <ActivityDialog requestId={'request_1' as Id<'borrowRequests'>} toolName="Tent" now={NOW} />,
    );
    const closed = query.mock.calls.map(([, args]) => args);
    fireEvent.click(screen.getByRole('button', { name: 'Activity for Tent' }));
    const last = query.mock.calls.at(-1) ?? [];

    const actual = {
      closed,
      query: getFunctionName(last[0] as typeof api.requests.activity),
      args: last[1],
      title: screen.getByRole('dialog').querySelector('h2')?.textContent,
    };
    const expected = {
      closed: ['skip'],
      query: 'requests:activity',
      args: { requestId: 'request_1' },
      title: 'Activity for Tent',
    };

    expect(actual).toEqual(expected);
  });
});
