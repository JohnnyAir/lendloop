import { NEIGHBOURHOOD_TIME_ZONE } from '@/convex/model/time';

const RELATIVE = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' });

const TIMESTAMP = new Intl.DateTimeFormat('en-GB', {
  timeZone: NEIGHBOURHOOD_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
});

const DAY_SECONDS = 86_400;
const MINUTE = ['minute', 60] as const;

/** Units from the largest down, each with its length in seconds; a month is an average one. */
const UNITS = [
  ['year', 365 * DAY_SECONDS],
  ['month', (365 / 12) * DAY_SECONDS],
  ['week', 7 * DAY_SECONDS],
  ['day', DAY_SECONDS],
  ['hour', 3_600],
  MINUTE,
] as const satisfies readonly (readonly [Intl.RelativeTimeFormatUnit, number])[];

/**
 * How long before (or after) `now` a stored timestamp is, such as "2 days ago". Under a
 * minute reads "just now", so clock skew between Convex and the browser never shows "in 3s".
 */
export const formatRelativeTime = (at: number, { now }: Readonly<{ now: number }>): string => {
  const seconds = (at - now) / 1_000;
  if (Math.abs(seconds) < 60) return 'just now';
  // At least a minute has passed, so the minute unit always matches; MINUTE only satisfies types.
  const [unit, size] = UNITS.find(([, length]) => Math.abs(seconds) >= length) ?? MINUTE;
  return RELATIVE.format(Math.trunc(seconds / size), unit);
};

/** The exact time of a stored timestamp in the neighbourhood's zone, for a tooltip. */
export const formatTimestamp = (at: number): string => TIMESTAMP.format(at);
