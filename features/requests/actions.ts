import {
  TRANSITIONS,
  type Party,
  type Reason,
  type RequestChange,
  type RequestStatus,
} from '@/convex/model/requests';

/** The changes a party can make from the request lists. */
export type RequestActionName = 'approve' | 'decline' | 'cancel' | 'markReturned';

/** The button for each change a party can make; system changes have none. */
const actionFor = (
  to: RequestChange['status'],
  reason: Reason | undefined,
): RequestActionName | undefined => {
  if (to === 'approved') return 'approve';
  if (to === 'declined' && reason === 'owner') return 'decline';
  if (to === 'cancelled' && reason === 'borrower') return 'cancel';
  if (to === 'returned') return 'markReturned';
  return undefined;
};

/**
 * The actions `party` can take on a request in `status`, read from the model's transition table
 * so the buttons never offer a change the server refuses.
 */
export const actionsFor = ({
  status,
  party,
}: Readonly<{ status: RequestStatus; party: Party }>): readonly RequestActionName[] =>
  TRANSITIONS.filter((row) => row.from === status && row.actor === party).flatMap((row) => {
    const action = actionFor(row.to, row.reason);
    return action === undefined ? [] : [action];
  });
