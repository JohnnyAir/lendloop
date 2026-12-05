import { describe, expect, test } from 'vitest';
import {
  parseClaimBody,
  parseCompleteBody,
  parseOverdueLoansBody,
  parseWorkflowFailureBody,
} from './webhooks.ts';

const FAILURE = {
  executionId: 'exec_123',
  workflowName: 'request-notification',
  failedNode: 'Send email',
  errorCode: 'SMTP_FAILED',
};

describe('parseClaimBody', () => {
  test.each([
    [
      'a notification claim',
      { kind: 'request_notification', eventKey: 'notify:r1:approved' },
      { kind: 'request_notification', eventKey: 'notify:r1:approved' },
    ],
    [
      'a reminder claim',
      { kind: 'overdue_reminder', requestId: 'jd7abc' },
      { kind: 'overdue_reminder', requestId: 'jd7abc' },
    ],
    [
      'a notification claim with a requestId',
      { kind: 'request_notification', requestId: 'x' },
      null,
    ],
    ['a reminder claim with an eventKey', { kind: 'overdue_reminder', eventKey: 'x' }, null],
    ['an unknown kind', { kind: 'other', eventKey: 'x' }, null],
    ['an extra key', { kind: 'request_notification', eventKey: 'x', more: 1 }, null],
    ['an empty key', { kind: 'request_notification', eventKey: '' }, null],
    [
      'a key over 200 characters',
      { kind: 'request_notification', eventKey: 'x'.repeat(201) },
      null,
    ],
    ['a key with a line break', { kind: 'request_notification', eventKey: 'a\nb' }, null],
    ['a non-string id', { kind: 'overdue_reminder', requestId: 7 }, null],
    ['an array', [], null],
    ['null', null, null],
  ])('given %s, should return %j', (_label, body, expected) => {
    const actual = parseClaimBody(body);

    expect(actual).toEqual(expected);
  });
});

describe('parseCompleteBody', () => {
  test.each([
    [
      'an event key',
      { eventKey: 'reminder:r1:2027-01-10' },
      { eventKey: 'reminder:r1:2027-01-10' },
    ],
    ['a missing key', {}, null],
    ['an extra key', { eventKey: 'x', status: 'sent' }, null],
    ['a number', { eventKey: 1 }, null],
  ])('given %s, should return %j', (_label, body, expected) => {
    const actual = parseCompleteBody(body);

    expect(actual).toEqual(expected);
  });
});

describe('parseOverdueLoansBody', () => {
  test.each([
    ['a null cursor', { cursor: null }, { cursor: null }],
    ['a cursor', { cursor: 'abc' }, { cursor: 'abc' }],
    ['an empty cursor', { cursor: '' }, null],
    ['a missing cursor', {}, null],
    ['a cursor over 1024 characters', { cursor: 'x'.repeat(1025) }, null],
    ['an extra key', { cursor: null, pageSize: 500 }, null],
  ])('given %s, should return %j', (_label, body, expected) => {
    const actual = parseOverdueLoansBody(body);

    expect(actual).toEqual(expected);
  });
});

describe('parseWorkflowFailureBody', () => {
  test.each([
    ['a valid report', FAILURE, FAILURE],
    ['an unknown error code', { ...FAILURE, errorCode: 'smtp_failed' }, null],
    ['an error message', { ...FAILURE, message: 'boom' }, null],
    ['an execution id with a slash', { ...FAILURE, executionId: 'a/b' }, null],
    ['an execution id over 64 characters', { ...FAILURE, executionId: 'a'.repeat(65) }, null],
    ['a node name over 128 characters', { ...FAILURE, failedNode: 'n'.repeat(129) }, null],
    ['a node name with a control character', { ...FAILURE, failedNode: 'a\u0007' }, null],
    ['an empty workflow name', { ...FAILURE, workflowName: '' }, null],
  ])('given %s, should return %j', (_label, body, expected) => {
    const actual = parseWorkflowFailureBody(body);

    expect(actual).toEqual(expected);
  });
});
