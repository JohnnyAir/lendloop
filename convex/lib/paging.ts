/** The largest page a signed-in list returns, whatever the client asks for. */
export const PAGE_SIZE_MAX = 50;

/** The client's paging options with a page size of whole items between 1 and the maximum. */
export const clampPage = <T extends Readonly<{ numItems: number }>>(paginationOpts: T): T => ({
  ...paginationOpts,
  numItems: Math.min(Math.max(Math.trunc(paginationOpts.numItems) || 1, 1), PAGE_SIZE_MAX),
});
