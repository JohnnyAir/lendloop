// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import type { Id } from '@/convex/_generated/dataModel';
import { findAxeViolations } from '@/lib/axe.test-helpers';
import {
  AdminDeliveriesTable,
  AdminWorkflowFailuresTable,
  type AdminDelivery,
  type AdminWorkflowFailure,
} from './admin-automation-tables';

afterEach(cleanup);

const NOW = Date.parse('2027-01-10T12:00:00Z');
const HOUR = 3_600_000;
const COPY = { loading: 'Loading failed deliveries', empty: 'No delivery has failed.' };
const noop = () => undefined;

const DELIVERIES: readonly AdminDelivery[] = [
  {
    requestId: 'request_1' as Id<'borrowRequests'>,
    tool: { name: 'Tent' },
    activity: {
      activityId: 'event_1' as Id<'automationEvents'>,
      notice: { kind: 'request_notification', event: { status: 'pending' }, recipient: 'owner' },
      delivery: { status: 'failed', at: NOW - 2 * HOUR },
    },
    attempts: 5,
    errorCode: 'http_5xx',
  },
  {
    requestId: 'request_2' as Id<'borrowRequests'>,
    tool: { name: 'Ladder' },
    activity: {
      activityId: 'event_2' as Id<'automationEvents'>,
      notice: { kind: 'overdue_reminder', date: '2027-01-10' },
      delivery: { status: 'claimed', at: NOW - 3 * HOUR, leaseUntil: NOW - HOUR },
    },
    attempts: 1,
  },
];

const FAILURES: readonly AdminWorkflowFailure[] = [
  {
    failureId: 'failure_1' as Id<'workflowFailures'>,
    executionId: 'exec-42',
    workflowName: 'Overdue reminders',
    failedNode: 'Send email',
    errorCode: 'SMTP_FAILED',
    occurredAt: NOW - 5 * 60_000,
  },
];

describe('AdminDeliveriesTable', () => {
  test.each([
    ['loading', { status: 'loading' } as const, 'Loading failed deliveries'],
    ['empty', { status: 'empty' } as const, 'No delivery has failed.'],
  ])('given %s, should say so', (_label, state, text) => {
    render(<AdminDeliveriesTable state={state} now={NOW} copy={COPY} onLoadMore={noop} />);

    const actual =
      screen.queryByRole('status', { name: text }) !== null || screen.queryByText(text) !== null;

    expect(actual).toEqual(true);
  });

  test('given failed and unconfirmed deliveries, should show each with its reason and attempts', () => {
    render(
      <AdminDeliveriesTable
        state={{ status: 'ready', items: DELIVERIES, more: 'none' }}
        now={NOW}
        copy={COPY}
        onLoadMore={noop}
      />,
    );

    const actual = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent);
    const expected = [
      'TentLender notification failed · 2 hours agon8n failed (5xx)5',
      'LadderReminder not confirmed · 1 hour ago—1',
    ];

    expect(actual).toEqual(expected);
  });

  test('given deliveries, should have no detectable accessibility violations', async () => {
    const { container } = render(
      <AdminDeliveriesTable
        state={{ status: 'ready', items: DELIVERIES, more: 'available' }}
        now={NOW}
        copy={COPY}
        onLoadMore={noop}
      />,
    );

    const actual = await findAxeViolations(container);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});

describe('AdminWorkflowFailuresTable', () => {
  test('given no failed runs, should say so', () => {
    render(<AdminWorkflowFailuresTable state={{ status: 'empty' }} now={NOW} onLoadMore={noop} />);

    const actual = screen.queryByText('No n8n run has failed.') !== null;

    expect(actual).toEqual(true);
  });

  test('given a failed run, should show its workflow, step, error, time and execution', () => {
    render(
      <AdminWorkflowFailuresTable
        state={{ status: 'ready', items: FAILURES, more: 'none' }}
        now={NOW}
        onLoadMore={noop}
      />,
    );

    const actual = screen.getAllByRole('cell').map((cell) => cell.textContent);
    const expected = [
      'Overdue reminders',
      'Send email',
      'Email could not be sent',
      '5 minutes ago',
      'exec-42',
    ];

    expect(actual).toEqual(expected);
  });
});
