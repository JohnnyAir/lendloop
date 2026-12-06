import type { LoanPhase } from '@/convex/model/requests';
import type { DeliveryErrorCode } from '@/convex/model/delivery';
import type { WorkflowErrorCode } from '@/convex/model/webhooks';

type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

/** How each loan phase is shown, and the badge style that signals it. */
export const LOAN_PHASE_BADGES: Readonly<
  Record<LoanPhase, Readonly<{ label: string; variant: BadgeVariant }>>
> = {
  upcoming: { label: 'Upcoming', variant: 'outline' },
  on_loan: { label: 'On loan', variant: 'secondary' },
  overdue: { label: 'Overdue', variant: 'destructive' },
  returned: { label: 'Returned', variant: 'outline' },
};

/** Why Convex gave up on a delivery, in words an admin can act on. */
export const DELIVERY_ERROR_LABELS: Readonly<Record<DeliveryErrorCode, string>> = {
  network_error: 'n8n could not be reached',
  http_4xx: 'n8n refused it (4xx)',
  http_5xx: 'n8n failed (5xx)',
  http_unexpected: 'Unexpected response',
  rate_limited: 'Rate limited',
  lease_expired: 'n8n never confirmed it',
  config_missing: 'Webhook not configured',
  data_missing: 'Request data missing',
};

/** What failed in an n8n run, as reported by the error workflow. */
export const WORKFLOW_ERROR_LABELS: Readonly<Record<WorkflowErrorCode, string>> = {
  SMTP_FAILED: 'Email could not be sent',
  CONVEX_HTTP_FAILED: 'Convex call failed',
  CODE_FAILED: 'Code step failed',
  TRIGGER_FAILED: 'Trigger failed',
  UNKNOWN: 'Unknown error',
};
