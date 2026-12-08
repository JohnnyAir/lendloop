import type { DeclineReason, CancelReason, RequestEvent } from './requests.ts';

export const REQUEST_NOTIFICATION_TYPES = [
  'request.created',
  'request.approved',
  'request.declined',
  'request.cancelled',
  'request.returned',
] as const;

/** Notices to a user that an admin marked or unmarked them as a Trusted Lender. */
export const TRUSTED_LENDER_TYPES = ['trusted_lender.marked', 'trusted_lender.unmarked'] as const;

export const NOTIFICATION_TYPES = [
  ...REQUEST_NOTIFICATION_TYPES,
  'listing.removed',
  ...TRUSTED_LENDER_TYPES,
] as const;

export type RequestNotificationType = (typeof REQUEST_NOTIFICATION_TYPES)[number];

type Recipient = Readonly<{ email: string; firstName: string }>;

/**
 * What n8n receives for one notification: only what the email needs. No ids other than the
 * event key, no email of anyone but the recipient, no description, note or admin identity.
 */
export type NotificationPayload =
  | Readonly<{
      eventKey: string;
      type: RequestNotificationType;
      reason?: DeclineReason | CancelReason;
      recipient: Recipient;
      tool: Readonly<{ name: string }>;
      dates: Readonly<{ start: string; end: string }>;
    }>
  | Readonly<{
      eventKey: string;
      type: 'listing.removed';
      recipient: Recipient;
      tool: Readonly<{ name: string }>;
    }>
  | Readonly<{
      eventKey: string;
      type: (typeof TRUSTED_LENDER_TYPES)[number];
      recipient: Recipient;
    }>;

/** The key of the notice to an owner that an admin removed their listing; a listing is removed once. */
export const listingRemovedKey = (toolId: string): string => `notify:tool:${toolId}:removed`;

/** The key of the notice that an admin changed a user's Trusted Lender mark at `at`. */
export const trustedLenderKey = ({
  userId,
  trusted,
  at,
}: Readonly<{ userId: string; trusted: boolean; at: number }>): string =>
  `notify:user:${userId}:${trusted ? 'trusted' : 'untrusted'}:${String(at)}`;

/** The payload telling an owner that an admin removed their listing. */
export const buildListingRemovedPayload = ({
  eventKey,
  recipient: { email, firstName },
  toolName,
}: Readonly<{
  eventKey: string;
  recipient: Recipient;
  toolName: string;
}>): NotificationPayload => ({
  eventKey,
  type: 'listing.removed',
  recipient: { email, firstName },
  tool: { name: toolName },
});

/** The payload telling a user that an admin marked or unmarked them as a Trusted Lender. */
export const buildTrustedLenderPayload = ({
  eventKey,
  recipient: { email, firstName },
  trusted,
}: Readonly<{
  eventKey: string;
  recipient: Recipient;
  trusted: boolean;
}>): NotificationPayload => ({
  eventKey,
  type: trusted ? 'trusted_lender.marked' : 'trusted_lender.unmarked',
  recipient: { email, firstName },
});

const toNotificationType = (event: RequestEvent): RequestNotificationType => {
  switch (event.status) {
    case 'pending':
      return 'request.created';
    case 'approved':
      return 'request.approved';
    case 'declined':
      return 'request.declined';
    case 'cancelled':
      return 'request.cancelled';
    case 'returned':
      return 'request.returned';
  }
};

/** The payload for the notification of a request entering `event`. */
export const buildNotificationPayload = ({
  eventKey,
  event,
  recipient: { email, firstName },
  toolName,
  startDate,
  endDate,
}: Readonly<{
  eventKey: string;
  event: RequestEvent;
  recipient: Recipient;
  toolName: string;
  startDate: string;
  endDate: string;
}>): NotificationPayload => ({
  eventKey,
  type: toNotificationType(event),
  ...('reason' in event ? { reason: event.reason } : {}),
  recipient: { email, firstName },
  tool: { name: toolName },
  dates: { start: startDate, end: endDate },
});

/**
 * A notice Convex pushes to the n8n webhook: every notice except an overdue reminder, which
 * n8n pulls.
 */
export type PushedNotice<Notice> = Exclude<Notice, { kind: 'overdue_reminder' }>;

export const isPushedNotice = <Notice extends Readonly<{ kind: string }>>(
  notice: Notice,
): notice is PushedNotice<Notice> => notice.kind !== 'overdue_reminder';
