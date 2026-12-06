import type { Activity } from '@/convex/model/activity';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { toActivityLabel, type ActivityTone } from './activity-label';
import { formatRelativeTime, formatTimestamp } from './relative-time';

const TONE_CLASS: Readonly<Record<ActivityTone, string>> = {
  normal: 'text-muted-foreground',
  pending: 'text-muted-foreground',
  warning: 'text-amber-700 dark:text-amber-400',
  error: 'text-destructive',
};

/** A stored time as "2 days ago", with the exact time in a tooltip and the `datetime` attribute. */
export const RelativeTime = ({ at, now }: Readonly<{ at: number; now: number }>) => (
  <TooltipProvider>
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="cursor-default underline decoration-dotted underline-offset-2"
        >
          <time dateTime={new Date(at).toISOString()}>{formatRelativeTime(at, { now })}</time>
        </button>
      </TooltipTrigger>
      <TooltipContent>{formatTimestamp(at)}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
);

/** One notification or reminder: what happened and when. Pure display. */
export const ActivityEntry = ({ activity, now }: Readonly<{ activity: Activity; now: number }>) => {
  const label = toActivityLabel(activity, { now });
  return (
    <span className={cn('text-xs', TONE_CLASS[label.tone])}>
      {label.text} · <RelativeTime at={label.at} now={now} />
    </span>
  );
};
