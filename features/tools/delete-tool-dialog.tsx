'use client';

import { useState, type ReactNode } from 'react';
import { useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { toErrorMessage } from '@/lib/app-error';

type Removal =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'removing' }>
  | Readonly<{ status: 'failed'; message: string }>;

/**
 * Who removes the listing. An owner cannot remove a tool out on loan; an admin can, and the
 * loan in progress stays until it is returned.
 */
const SCOPES = {
  owner: {
    mutation: api.tools.remove,
    description:
      'Neighbours will no longer see it. Its open requests and loans that have not started will be cancelled. This cannot be undone.',
  },
  admin: {
    mutation: api.admin.removeTool,
    description:
      'Neighbours will no longer see it. Its open requests and loans that have not started will be cancelled, and a loan in progress stays until it is returned. This cannot be undone.',
  },
} as const;

type DeleteToolDialogProps = Readonly<{
  toolId: Id<'tools'>;
  name: string;
  trigger: ReactNode;
  scope?: keyof typeof SCOPES;
}>;

/** Asks before removing a listing, as its owner or as an admin. The server enforces who may. */
export const DeleteToolDialog = ({
  toolId,
  name,
  trigger,
  scope = 'owner',
}: DeleteToolDialogProps) => {
  const { mutation, description } = SCOPES[scope];
  const remove = useMutation(mutation);
  const [open, setOpen] = useState(false);
  const [removal, setRemoval] = useState<Removal>({ status: 'idle' });

  const confirm = () => {
    if (removal.status === 'removing') return;
    setRemoval({ status: 'removing' });
    remove({ toolId }).then(
      () => {
        setOpen(false);
        setRemoval({ status: 'idle' });
      },
      (error: unknown) => {
        setRemoval({ status: 'failed', message: toErrorMessage(error) });
      },
    );
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setRemoval({ status: 'idle' });
      }}
    >
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {removal.status === 'failed' && (
          <p role="alert" className="text-sm text-destructive">
            {removal.message}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Keep listing</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={removal.status === 'removing'}
            onClick={(event) => {
              // Keep the dialog open until the server answers, so an error can be shown.
              event.preventDefault();
              confirm();
            }}
          >
            {removal.status === 'removing' ? 'Removing…' : 'Remove listing'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
