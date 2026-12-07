import type { Delivery } from './delivery.ts';
import { selectRecipient, type Party, type RequestEvent } from './requests.ts';

/**
 * What an automation row was about: a request notification to a party, an overdue reminder, or
 * a notice to a lender that an admin removed their listing or changed their Trusted Lender mark.
 */
export type ActivityNotice =
  | Readonly<{ kind: 'request_notification'; event: RequestEvent; recipient: Party }>
  | Readonly<{ kind: 'overdue_reminder'; date: string }>
  | Readonly<{ kind: 'listing_removed' }>
  | Readonly<{ kind: 'trusted_lender_changed'; trusted: boolean }>;

/**
 * How far a delivery got, with the time of its latest step: when it was queued, sent or given
 * up on. A claim also carries when its lease ends, after which it is unconfirmed.
 */
export type ActivityDelivery =
  | Readonly<{ status: 'queued'; at: number }>
  | Readonly<{ status: 'claimed'; at: number; leaseUntil: number }>
  | Readonly<{ status: 'delivered'; at: number }>
  | Readonly<{ status: 'failed'; at: number }>;

/** One notification or reminder. `activityId` only tells rows apart; it reveals nothing. */
export type Activity<Id extends string = string> = Readonly<{
  activityId: Id;
  notice: ActivityNotice;
  delivery: ActivityDelivery;
}>;

type StoredActivity<Id extends string> = Readonly<{
  _id: Id;
  _creationTime: number;
  notice:
    | Readonly<{ kind: 'request_notification'; event: RequestEvent }>
    | Readonly<{ kind: 'overdue_reminder'; date: string }>
    | Readonly<{ kind: 'listing_removed' }>
    | Readonly<{ kind: 'trusted_lender_changed'; trusted: boolean }>;
  delivery: Delivery;
}>;

/** The notice as a reader sees it: no tool or user id. */
const toActivityNotice = (notice: StoredActivity<string>['notice']): ActivityNotice => {
  switch (notice.kind) {
    case 'request_notification':
      return {
        kind: 'request_notification',
        event: notice.event,
        recipient: selectRecipient(notice.event),
      };
    case 'overdue_reminder':
      return { kind: 'overdue_reminder', date: notice.date };
    case 'listing_removed':
      return { kind: 'listing_removed' };
    case 'trusted_lender_changed':
      return { kind: 'trusted_lender_changed', trusted: notice.trusted };
  }
};

const toActivityDelivery = (delivery: Delivery, createdAt: number): ActivityDelivery => {
  switch (delivery.status) {
    case 'queued':
      return { status: 'queued', at: createdAt };
    case 'claimed':
      return { status: 'claimed', at: createdAt, leaseUntil: delivery.leaseUntil };
    case 'delivered':
      return { status: 'delivered', at: delivery.deliveredAt };
    case 'failed':
      return { status: 'failed', at: delivery.failedAt };
  }
};

/**
 * What a party sees of an automation row: whom it told and how far it got. No idempotency key,
 * attempt count, error code or address.
 */
export const toActivity = <Id extends string>(row: StoredActivity<Id>): Activity<Id> => ({
  activityId: row._id,
  notice: toActivityNotice(row.notice),
  delivery: toActivityDelivery(row.delivery, row._creationTime),
});

/** A delivery's outcome as the reader sees it at `now`. A claim whose lease ended is unconfirmed. */
export type ActivityOutcome = 'queued' | 'sending' | 'sent' | 'unconfirmed' | 'failed';

export const toActivityOutcome = (
  delivery: ActivityDelivery,
  { now }: Readonly<{ now: number }>,
): ActivityOutcome => {
  switch (delivery.status) {
    case 'queued':
      return 'queued';
    case 'claimed':
      return delivery.leaseUntil > now ? 'sending' : 'unconfirmed';
    case 'delivered':
      return 'sent';
    case 'failed':
      return 'failed';
  }
};

/** When the outcome happened: an unconfirmed claim dates from the end of its lease. */
export const activityTime = (delivery: ActivityDelivery, { now }: Readonly<{ now: number }>) =>
  delivery.status === 'claimed' && toActivityOutcome(delivery, { now }) === 'unconfirmed'
    ? delivery.leaseUntil
    : delivery.at;
