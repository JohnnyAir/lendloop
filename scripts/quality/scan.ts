import { findSecrets } from './secrets.ts';

export const MAX_BYTES = 1_000_000;

/** Returned for a listed file that cannot be read: the scan reports it instead of skipping. */
export const UNREADABLE = Symbol('unreadable');

/** File content; `undefined` means nothing to scan (deleted file, symlink). */
export type ReadResult = Buffer | undefined | typeof UNREADABLE;

/** What a scan reads: the files to check and how to read each one. */
export type Source = Readonly<{
  list: () => readonly string[];
  read: (file: string) => ReadResult;
}>;

/** Findings for one file: `path:line rule`, never the matched value. */
export const scanContent = (file: string, content: ReadResult): readonly string[] => {
  if (content === undefined) return [];
  if (content === UNREADABLE) return [`${file} could not be read; the scan fails closed`];
  if (content.length > MAX_BYTES) {
    return [`${file} is larger than ${String(MAX_BYTES)} bytes; split it or review it by hand`];
  }
  return findSecrets(content.toString('utf8')).map(
    ({ rule, line }) => `${file}:${String(line)} ${rule}`,
  );
};

/** Scans every file a source lists, with that source's reader. */
export const scanSource = ({ list, read }: Source): readonly string[] =>
  list().flatMap((file) => scanContent(file, read(file)));
