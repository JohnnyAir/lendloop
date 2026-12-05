/**
 * Bodies n8n sends to the signed Convex endpoints. Each parser turns a verified, JSON-decoded
 * body into a typed value, or null when it has any other shape, so the endpoints trust the type
 * from then on. Unknown keys are rejected: a body carries exactly what the contract names.
 */
import { hasControlCharacters } from './text.ts';

/** The largest body any n8n endpoint accepts, in bytes. */
export const MAX_BODY_BYTES = 16 * 1024;

/** Error codes the n8n error workflow may record. It maps failures to these by node type. */
export const WORKFLOW_ERROR_CODES = [
  'SMTP_FAILED',
  'CONVEX_HTTP_FAILED',
  'CODE_FAILED',
  'TRIGGER_FAILED',
  'UNKNOWN',
] as const;

export type WorkflowErrorCode = (typeof WORKFLOW_ERROR_CODES)[number];

export const EXECUTION_ID_MAX = 64;
export const WORKFLOW_TEXT_MAX = 128;
const EVENT_KEY_MAX = 200;
const REQUEST_ID_MAX = 64;
const CURSOR_MAX = 1024;

const EXECUTION_ID_SHAPE = /^[A-Za-z0-9_-]+$/u;

export type ClaimBody =
  | Readonly<{ kind: 'request_notification'; eventKey: string }>
  | Readonly<{ kind: 'overdue_reminder'; requestId: string }>;

export type CompleteBody = Readonly<{ eventKey: string }>;

export type OverdueLoansBody = Readonly<{ cursor: string | null }>;

export type WorkflowFailureBody = Readonly<{
  executionId: string;
  workflowName: string;
  failedNode: string;
  errorCode: WorkflowErrorCode;
}>;

type JsonObject = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The object when its keys are exactly `keys`, in any order; otherwise null. */
const withKeys = (value: unknown, keys: readonly string[]): JsonObject | null => {
  if (!isObject(value)) return null;
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => Object.hasOwn(value, key))
    ? value
    : null;
};

/** A non-empty single-line string of at most `max` characters, as sent (never trimmed). */
const asText = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value !== '' && value.length <= max && !hasControlCharacters(value)
    ? value
    : null;

const WORKFLOW_ERROR_CODE_SET: ReadonlySet<string> = new Set(WORKFLOW_ERROR_CODES);

const isWorkflowErrorCode = (value: unknown): value is WorkflowErrorCode =>
  typeof value === 'string' && WORKFLOW_ERROR_CODE_SET.has(value);

export const parseClaimBody = (value: unknown): ClaimBody | null => {
  const notification = withKeys(value, ['kind', 'eventKey']);
  if (notification?.kind === 'request_notification') {
    const eventKey = asText(notification.eventKey, EVENT_KEY_MAX);
    return eventKey === null ? null : { kind: 'request_notification', eventKey };
  }
  const reminder = withKeys(value, ['kind', 'requestId']);
  if (reminder?.kind === 'overdue_reminder') {
    const requestId = asText(reminder.requestId, REQUEST_ID_MAX);
    return requestId === null ? null : { kind: 'overdue_reminder', requestId };
  }
  return null;
};

export const parseCompleteBody = (value: unknown): CompleteBody | null => {
  const body = withKeys(value, ['eventKey']);
  const eventKey = body === null ? null : asText(body.eventKey, EVENT_KEY_MAX);
  return eventKey === null ? null : { eventKey };
};

export const parseOverdueLoansBody = (value: unknown): OverdueLoansBody | null => {
  const body = withKeys(value, ['cursor']);
  if (body === null) return null;
  if (body.cursor === null) return { cursor: null };
  const cursor = asText(body.cursor, CURSOR_MAX);
  return cursor === null ? null : { cursor };
};

export const parseWorkflowFailureBody = (value: unknown): WorkflowFailureBody | null => {
  const body = withKeys(value, ['executionId', 'workflowName', 'failedNode', 'errorCode']);
  if (body === null || !isWorkflowErrorCode(body.errorCode)) return null;
  const executionId = asText(body.executionId, EXECUTION_ID_MAX);
  const workflowName = asText(body.workflowName, WORKFLOW_TEXT_MAX);
  const failedNode = asText(body.failedNode, WORKFLOW_TEXT_MAX);
  return executionId === null ||
    !EXECUTION_ID_SHAPE.test(executionId) ||
    workflowName === null ||
    failedNode === null
    ? null
    : { executionId, workflowName, failedNode, errorCode: body.errorCode };
};
