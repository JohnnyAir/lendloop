import type { Activity, ActivityOutcome } from '@/convex/model/activity';
import { activityTime, toActivityOutcome } from '@/convex/model/activity';
import type { Party, RequestEvent } from '@/convex/model/requests';

export type ActivityTone = 'normal' | 'pending' | 'warning' | 'error';

export type ActivityLabel = Readonly<{
  text: string;
  tone: ActivityTone;
  /** When the outcome happened, from the stored timestamp. */
  at: number;
}>;

const PARTY: Readonly<Record<Party, string>> = { owner: 'lender', borrower: 'borrower' };

const EVENT: Readonly<Record<RequestEvent['status'], string>> = {
  pending: 'the new request',
  approved: 'the approval',
  declined: 'the decline',
  cancelled: 'the cancellation',
  returned: 'the return',
};

const TONE: Readonly<Record<ActivityOutcome, ActivityTone>> = {
  queued: 'pending',
  sending: 'pending',
  sent: 'normal',
  unconfirmed: 'warning',
  failed: 'error',
};

const capitalise = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const notificationText = (
  outcome: ActivityOutcome,
  { party, event }: Readonly<{ party: string; event: string }>,
): string => {
  switch (outcome) {
    case 'queued':
    case 'sending':
      return `Notifying the ${party} of ${event}`;
    case 'sent':
      return `${capitalise(party)} notified of ${event}`;
    case 'unconfirmed':
      return `${capitalise(party)} notification not confirmed`;
    case 'failed':
      return `${capitalise(party)} notification failed`;
  }
};

const REMINDER_TEXT: Readonly<Record<ActivityOutcome, string>> = {
  queued: 'Sending reminder',
  sending: 'Sending reminder',
  sent: 'Reminder sent',
  unconfirmed: 'Reminder not confirmed',
  failed: 'Reminder failed',
};

const toText = (notice: Activity['notice'], outcome: ActivityOutcome): string => {
  switch (notice.kind) {
    case 'overdue_reminder':
      return REMINDER_TEXT[outcome];
    case 'request_notification':
      return notificationText(outcome, {
        party: PARTY[notice.recipient],
        event: EVENT[notice.event.status],
      });
    case 'listing_removed':
      return notificationText(outcome, { party: PARTY.owner, event: 'the listing removal' });
    case 'trusted_lender_changed':
      return notificationText(outcome, {
        party: PARTY.owner,
        event: notice.trusted ? 'the Trusted Lender mark' : 'the removed Trusted Lender mark',
      });
  }
};

/**
 * What one notification or reminder says to a reader at `now`. Failed and unconfirmed
 * deliveries get their own wording and tone, so they are never shown as sent.
 */
export const toActivityLabel = (
  { notice, delivery }: Activity,
  { now }: Readonly<{ now: number }>,
): ActivityLabel => {
  const outcome = toActivityOutcome(delivery, { now });
  return {
    text: toText(notice, outcome),
    tone: TONE[outcome],
    at: activityTime(delivery, { now }),
  };
};
