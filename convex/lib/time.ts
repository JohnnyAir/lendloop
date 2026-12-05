import { appError } from '../model/errors.ts';
import { parseIsoDate, type IsoDate } from '../model/time.ts';

/** A client-supplied `asOf` date, or INVALID_INPUT. */
export const requireIsoDate = (value: string): IsoDate => {
  const date = parseIsoDate(value);
  if (date === null) throw appError('INVALID_INPUT');
  return date;
};
