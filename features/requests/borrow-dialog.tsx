'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  addDays,
  BOOKING_HORIZON_DAYS,
  LOAN_MAX_DAYS,
  parseDateRange,
  parseIsoDate,
  toLocalDate,
  type DateRange,
  type IsoDate,
} from '@/convex/model/time';
import { REQUEST_NOTE_MAX } from '@/convex/model/validators';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toErrorMessage } from '@/lib/app-error';
import { formatDateRange } from './dates';
import {
  EMPTY_REQUEST_FORM,
  validateRequestForm,
  type RequestFormErrors,
  type RequestFormValues,
} from './request-form';

type Submission =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'sending' }>
  | Readonly<{ status: 'sent' }>
  | Readonly<{ status: 'failed'; message: string }>;

type BorrowDialogProps = Readonly<{ toolId: Id<'tools'>; name: string; trigger: ReactNode }>;

/** The server's ranges as dates; a malformed one cannot be shown or checked, so it is dropped. */
const toDateRanges = (
  ranges: readonly Readonly<{ startDate: string; endDate: string }>[],
): readonly DateRange[] => ranges.flatMap((range) => parseDateRange(range) ?? []);

/** The tool's bookings from today, so the borrower can pick free dates. */
const BookedDates = ({ booked }: Readonly<{ booked: readonly DateRange[] | undefined }>) => {
  if (booked === undefined) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Checking bookings…
      </p>
    );
  }
  if (booked.length === 0) {
    return <p className="text-sm text-muted-foreground">No bookings yet: any dates are free.</p>;
  }
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="font-medium">Already booked</p>
      <ul className="list-inside list-disc text-muted-foreground">
        {booked.map((range) => (
          <li key={range.startDate}>{formatDateRange(range)}</li>
        ))}
      </ul>
    </div>
  );
};

type BorrowFieldsProps = Readonly<{
  asOf: IsoDate;
  values: RequestFormValues;
  errors: RequestFormErrors;
  submission: Submission;
  onChange: (change: Partial<RequestFormValues>) => void;
  onSubmit: () => void;
}>;

/** The dates and note with their errors. Pure display: the dialog owns the state. */
const BorrowFields = ({
  asOf,
  values,
  errors,
  submission,
  onChange,
  onSubmit,
}: BorrowFieldsProps) => {
  const lastStart = addDays(asOf, BOOKING_HORIZON_DAYS);
  const start = parseIsoDate(values.startDate);
  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <FieldGroup>
        <Field data-invalid={errors.dates !== undefined}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <FieldLabel htmlFor="request-start">Start date</FieldLabel>
              <Input
                id="request-start"
                type="date"
                min={asOf}
                max={lastStart}
                value={values.startDate}
                aria-invalid={errors.dates !== undefined}
                onChange={(event) => {
                  onChange({ startDate: event.target.value });
                }}
              />
            </div>
            <div className="flex flex-col gap-2">
              <FieldLabel htmlFor="request-end">End date</FieldLabel>
              <Input
                id="request-end"
                type="date"
                min={start ?? asOf}
                max={addDays(start ?? lastStart, LOAN_MAX_DAYS - 1)}
                value={values.endDate}
                aria-invalid={errors.dates !== undefined}
                onChange={(event) => {
                  onChange({ endDate: event.target.value });
                }}
              />
            </div>
          </div>
          <FieldDescription>
            {`Up to ${String(LOAN_MAX_DAYS)} days, starting within ${String(BOOKING_HORIZON_DAYS)} days.`}
          </FieldDescription>
          {errors.dates !== undefined && <FieldError>{errors.dates}</FieldError>}
        </Field>
        <Field data-invalid={errors.note !== undefined}>
          <FieldLabel htmlFor="request-note">Note for the lender (optional)</FieldLabel>
          <Textarea
            id="request-note"
            value={values.note}
            maxLength={REQUEST_NOTE_MAX}
            aria-invalid={errors.note !== undefined}
            onChange={(event) => {
              onChange({ note: event.target.value });
            }}
          />
          {errors.note !== undefined && <FieldError>{errors.note}</FieldError>}
        </Field>
      </FieldGroup>
      {submission.status === 'failed' && (
        <p role="alert" className="text-sm text-destructive">
          {submission.message}
        </p>
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={submission.status === 'sending'}>
          {submission.status === 'sending' ? 'Sending…' : 'Send request'}
        </Button>
      </DialogFooter>
    </form>
  );
};

/**
 * A dialog to ask to borrow a neighbour's tool for a date range. It shows the tool's bookings
 * and checks the server's rules early; the server checks them again, with ownership and overlap.
 */
export const BorrowDialog = ({ toolId, name, trigger }: BorrowDialogProps) => {
  const create = useMutation(api.requests.create);
  const [open, setOpen] = useState(false);
  const [asOf, setAsOf] = useState(() => toLocalDate(Date.now()));
  const [values, setValues] = useState(EMPTY_REQUEST_FORM);
  const [errors, setErrors] = useState<RequestFormErrors>({});
  const [submission, setSubmission] = useState<Submission>({ status: 'idle' });
  const ranges = useQuery(api.requests.bookedRanges, open ? { toolId, asOf } : 'skip');
  const booked = ranges === undefined ? undefined : toDateRanges(ranges);

  /**
   * Opens on today's date. An outcome that arrived while the dialog was closed (sent or failed)
   * and a request still sending are kept, so the borrower always sees how it ended; otherwise
   * the form starts empty.
   */
  const start = () => {
    setAsOf(toLocalDate(Date.now()));
    if (submission.status !== 'idle') return;
    setValues(EMPTY_REQUEST_FORM);
    setErrors({});
  };

  /** Closing after seeing an outcome lets the next opening start a fresh request. */
  const finish = () => {
    if (submission.status === 'sent' || submission.status === 'failed') {
      setSubmission({ status: 'idle' });
    }
  };

  const submit = () => {
    if (submission.status === 'sending') return;
    const result = validateRequestForm(values, { asOf, booked });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSubmission({ status: 'sending' });
    create({ toolId, ...result.fields }).then(
      () => {
        setSubmission({ status: 'sent' });
      },
      (error: unknown) => {
        setSubmission({ status: 'failed', message: toErrorMessage(error) });
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) start();
        else finish();
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Borrow {name}</DialogTitle>
          <DialogDescription>
            The lender sees your first name, the dates and your note.
          </DialogDescription>
        </DialogHeader>
        {submission.status === 'sent' ? (
          <>
            <p role="status" className="text-sm">
              Request sent. You can follow it in{' '}
              <Link href="/app/requests" className="underline underline-offset-4">
                My requests
              </Link>
              .
            </p>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button">Done</Button>
              </DialogClose>
            </DialogFooter>
          </>
        ) : (
          <>
            <BookedDates booked={booked} />
            <BorrowFields
              asOf={asOf}
              values={values}
              errors={errors}
              submission={submission}
              onChange={(change) => {
                setValues((current) => ({ ...current, ...change }));
              }}
              onSubmit={submit}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
