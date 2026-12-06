/** LendLoop serves one neighbourhood, so every calendar date is read in this zone. */
export const NEIGHBOURHOOD_TIME_ZONE = 'Europe/London';

/** A valid calendar date as `YYYY-MM-DD`. These strings sort in date order. */
export type IsoDate = string & { readonly __brand: 'IsoDate' };

/** Longest loan, counting the start and end dates. */
export const LOAN_MAX_DAYS = 30;

/** How far ahead a loan may start. Bounds the loans a tool can have booked at once. */
export const BOOKING_HORIZON_DAYS = 90;

export type DateRange = Readonly<{ startDate: IsoDate; endDate: IsoDate }>;

export const DAY_MS = 86_400_000;
const ISO_DATE_SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/u;

/** Midnight UTC at the start of the date. */
export const toUtcMs = (date: IsoDate): number => Date.parse(`${date}T00:00:00Z`);

const fromUtcMs = (ms: number): IsoDate => new Date(ms).toISOString().slice(0, 10) as IsoDate;

/** The date, or null when the text is not `YYYY-MM-DD` or names a day that does not exist. */
export const parseIsoDate = (value: string): IsoDate | null => {
  const match = ISO_DATE_SHAPE.exec(value);
  if (match === null) return null;
  const [, year = '', month = '', day = ''] = match;
  const ms = Date.UTC(Number(year), Number(month) - 1, Number(day));
  // Date.UTC rolls invalid days over (2027-02-30 becomes 2027-03-02), so compare the round trip.
  return Number.isNaN(ms) || fromUtcMs(ms) !== value ? null : (value as IsoDate);
};

const LOCAL_DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: NEIGHBOURHOOD_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The neighbourhood's calendar date at the given instant. */
export const toLocalDate = (timestampMs: number): IsoDate => {
  const parts = LOCAL_DATE_FORMAT.formatToParts(timestampMs);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? '';
  const date = parseIsoDate(`${part('year')}-${part('month')}-${part('day')}`);
  if (date === null) throw new Error('Could not format the local date');
  return date;
};

/** The date `days` days after `date` (before it when negative). */
export const addDays = (date: IsoDate, days: number): IsoDate =>
  fromUtcMs(toUtcMs(date) + days * DAY_MS);

/** Days in a range, counting both the start and the end date. */
export const countLoanDays = ({ startDate, endDate }: DateRange): number =>
  Math.round((toUtcMs(endDate) - toUtcMs(startDate)) / DAY_MS) + 1;

/** Both dates of a range, or null when either is not a valid `YYYY-MM-DD` date. */
export const parseDateRange = ({
  startDate,
  endDate,
}: Readonly<{ startDate: string; endDate: string }>): DateRange | null => {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  return start === null || end === null ? null : { startDate: start, endDate: end };
};

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export const daysBetween = (from: IsoDate, to: IsoDate): number =>
  Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);

/** True when two inclusive date ranges share at least one day. */
export const doRangesOverlap = (a: DateRange, b: DateRange): boolean =>
  a.startDate <= b.endDate && b.startDate <= a.endDate;

export type LoanRangeResult =
  | Readonly<{ ok: true; range: DateRange }>
  | Readonly<{
      ok: false;
      reason: 'invalid_date' | 'end_before_start' | 'start_in_past' | 'too_far_ahead' | 'too_long';
    }>;

/**
 * Checks a requested loan range against today's date (`asOf`), the booking horizon and the
 * longest allowed loan.
 */
export const parseLoanRange = ({
  startDate,
  endDate,
  asOf,
}: Readonly<{ startDate: string; endDate: string; asOf: IsoDate }>): LoanRangeResult => {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (start === null || end === null) return { ok: false, reason: 'invalid_date' };
  if (end < start) return { ok: false, reason: 'end_before_start' };
  if (start < asOf) return { ok: false, reason: 'start_in_past' };
  if (start > addDays(asOf, BOOKING_HORIZON_DAYS)) return { ok: false, reason: 'too_far_ahead' };
  const range = { startDate: start, endDate: end };
  if (countLoanDays(range) > LOAN_MAX_DAYS) return { ok: false, reason: 'too_long' };
  return { ok: true, range };
};
