import type { DeclineReason, CancelReason, RequestEvent } from './requests.ts';

export const NOTIFICATION_TYPES = [
  'request.created',
  'request.approved',
  'request.declined',
  'request.cancelled',
  'request.returned',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * What n8n receives for one request notification: only what the email needs. No ids other
 * than the event key, no email of the other party, no description or note.
 */
export type NotificationPayload = Readonly<{
  eventKey: string;
  type: NotificationType;
  reason?: DeclineReason | CancelReason;
  recipient: Readonly<{ email: string; firstName: string }>;
  tool: Readonly<{ name: string }>;
  dates: Readonly<{ start: string; end: string }>;
}>;

const toNotificationType = (event: RequestEvent): NotificationType => {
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
  recipient: NotificationPayload['recipient'];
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
