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
import { useNow } from '@/hooks/use-now';
import { ActivityEntry } from './activity-entry';

/** A request's notifications and reminders, newest first. Pure display. */
export const ActivityTimeline = ({
  activity,
  now,
}: Readonly<{ activity: readonly Activity[] | undefined; now: number }>) => {
  if (activity === undefined) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading activity…
      </p>
    );
  }
  if (activity.length === 0) {
    return <p className="text-sm text-muted-foreground">No notifications have been sent yet.</p>;
  }
  return (
    <ol className="flex flex-col gap-2 border-l pl-4">
      {activity.map((entry) => (
        <li key={entry.activityId}>
          <ActivityEntry activity={entry} now={now} />
        </li>
      ))}
    </ol>
  );
};

type ActivityDialogProps = Readonly<{ requestId: Id<'borrowRequests'>; toolName: string }>;

/** Opens a request's automation timeline; the query runs only while the dialog is open. */
export const ActivityDialog = ({ requestId, toolName }: ActivityDialogProps) => {
  const [open, setOpen] = useState(false);
  const now = useNow();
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
            Notifications and reminders sent about this request.
          </DialogDescription>
        </DialogHeader>
        <ActivityTimeline activity={activity} now={now} />
      </DialogContent>
    </Dialog>
  );
};
