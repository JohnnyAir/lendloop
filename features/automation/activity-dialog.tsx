'use client';

import { useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import type { Activity } from '@/convex/model/activity';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ActivityEntry } from './activity-entry';

/** The shape `requests.activity` returns. */
type ActivityPage = Readonly<{ entries: readonly Activity[]; truncated: boolean }>;

/** A request's notifications and reminders, newest first. Pure display. */
export const ActivityTimeline = ({
  activity,
  now,
}: Readonly<{ activity: ActivityPage | undefined; now: number }>) => {
  if (activity === undefined) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading activity…
      </p>
    );
  }
  if (activity.entries.length === 0) {
    return <p className="text-sm text-muted-foreground">No notifications have been sent yet.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-2 border-l pl-4">
        {activity.entries.map((entry) => (
          <li key={entry.activityId}>
            <ActivityEntry activity={entry} now={now} />
          </li>
        ))}
      </ol>
      {activity.truncated && (
        <p className="text-xs text-muted-foreground">
          Showing the latest {activity.entries.length} entries. Older ones are not shown.
        </p>
      )}
    </div>
  );
};

type ActivityDialogProps = Readonly<{
  requestId: Id<'borrowRequests'>;
  toolName: string;
  /** The current time from the page, for how long ago each entry happened. */
  now: number;
}>;

/** Opens a request's automation timeline; the query runs only while the dialog is open. */
export const ActivityDialog = ({ requestId, toolName, now }: ActivityDialogProps) => {
  const [open, setOpen] = useState(false);
  const activity = useQuery(api.requests.activity, open ? { requestId } : 'skip');
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Activity for ${toolName}`}>
          Activity
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Activity for {toolName}</DialogTitle>
          <DialogDescription>
            Notifications and reminders about this request, newest first.
          </DialogDescription>
        </DialogHeader>
        <ActivityTimeline activity={activity} now={now} />
      </DialogContent>
    </Dialog>
  );
};
