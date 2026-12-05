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

type DeleteToolDialogProps = Readonly<{
  toolId: Id<'tools'>;
  name: string;
  trigger: ReactNode;
}>;

/** Asks before removing one of the caller's listings; the server refuses one out on loan. */
export const DeleteToolDialog = ({ toolId, name, trigger }: DeleteToolDialogProps) => {
  const remove = useMutation(api.tools.remove);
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
          <AlertDialogDescription>
            Neighbours will no longer see it. Its open requests and loans that have not started will
            be cancelled. This cannot be undone.
          </AlertDialogDescription>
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
