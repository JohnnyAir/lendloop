const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** A `YYYY-MM-DD` date for reading, such as "12 Jan 2027". Dates are calendar days, not instants. */
export const formatDate = (date: string): string => {
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(ms) ? date : DATE_FORMAT.format(ms);
};

/** An inclusive date range for reading; a one-day range shows its date once. */
export const formatDateRange = ({
  startDate,
  endDate,
}: Readonly<{ startDate: string; endDate: string }>): string =>
  startDate === endDate
    ? formatDate(startDate)
    : `${formatDate(startDate)} – ${formatDate(endDate)}`;
