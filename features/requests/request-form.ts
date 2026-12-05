import { checkText } from '@/convex/model/text';
import { textMessage } from '@/features/tools/tool-form';
import {
  BOOKING_HORIZON_DAYS,
  doRangesOverlap,
  LOAN_MAX_DAYS,
  parseLoanRange,
  type DateRange,
  type IsoDate,
  type LoanRangeResult,
} from '@/convex/model/time';
import { parseRequestNote, REQUEST_NOTE_MAX } from '@/convex/model/validators';

export type RequestFormValues = Readonly<{ startDate: string; endDate: string; note: string }>;

export type RequestFields = Readonly<{ startDate: string; endDate: string; note?: string }>;

export type RequestFormErrors = Readonly<{ dates?: string; note?: string }>;

export type RequestFormResult =
  | Readonly<{ ok: true; fields: RequestFields }>
  | Readonly<{ ok: false; errors: RequestFormErrors }>;

export const EMPTY_REQUEST_FORM: RequestFormValues = { startDate: '', endDate: '', note: '' };

type RangeReason = Extract<LoanRangeResult, { ok: false }>['reason'];

const RANGE_MESSAGES: Readonly<Record<RangeReason, string>> = {
  invalid_date: 'Choose a start and an end date.',
  end_before_start: 'The end date must be on or after the start date.',
  start_in_past: 'The start date cannot be in the past.',
  too_far_ahead: `Loans can start up to ${String(BOOKING_HORIZON_DAYS)} days ahead.`,
  too_long: `Loans can last up to ${String(LOAN_MAX_DAYS)} days.`,
};

/** The note is optional, so only a long or malformed note is an error. */
const noteError = (note: string): string | undefined => {
  const checked = checkText(note, { max: REQUEST_NOTE_MAX });
  return !checked.ok && checked.reason === 'empty'
    ? undefined
    : textMessage(checked, { label: 'note', max: REQUEST_NOTE_MAX });
};

export const BOOKED_MESSAGE = 'Those dates overlap a booking. Please choose other dates.';

const datesError = (range: LoanRangeResult, booked: readonly DateRange[]): string | undefined => {
  if (!range.ok) return RANGE_MESSAGES[range.reason];
  return booked.some((loan) => doRangesOverlap(loan, range.range)) ? BOOKED_MESSAGE : undefined;
};

/**
 * Checks a borrow request with the server's own rules (`parseLoanRange`, `parseRequestNote`) for
 * today's date, so the dialog accepts what `requests.create` accepts and says why when not.
 * `booked` are the tool's known bookings; the server still checks them, as they can change.
 */
export const validateRequestForm = (
  values: RequestFormValues,
  { asOf, booked = [] }: Readonly<{ asOf: IsoDate; booked?: readonly DateRange[] }>,
): RequestFormResult => {
  const range = parseLoanRange({ startDate: values.startDate, endDate: values.endDate, asOf });
  const note = parseRequestNote(values.note);
  const dates = datesError(range, booked);
  if (range.ok && dates === undefined && note.ok) {
    return {
      ok: true,
      fields: { ...range.range, ...(note.value === undefined ? {} : { note: note.value }) },
    };
  }
  return {
    ok: false,
    errors: {
      dates,
      note: noteError(values.note),
    },
  };
};
