import { auth } from '@clerk/nextjs/server';
import { fetchQuery } from 'convex/nextjs';
import { notFound } from 'next/navigation';
import { api } from '@/convex/_generated/api';
import { toErrorCode } from '@/convex/model/errors';
import { isAdminRole } from '@/convex/model/users';

/** Whether the signed-in caller is an admin; unknown callers are not, other failures throw. */
export const isCurrentUserAdmin = async (): Promise<boolean> => {
  const token = await (await auth()).getToken({ template: 'convex' });
  if (token === null) return false;
  try {
    const { role } = await fetchQuery(api.users.getCurrent, {}, { token });
    return isAdminRole(role);
  } catch (error) {
    // No user row yet: the account gate has not created it, so they cannot be an admin.
    if (toErrorCode(error) === 'UNAUTHENTICATED') return false;
    throw error;
  }
};

/**
 * The guard every page under /app/admin calls first: the 404 page unless the caller is an admin,
 * so the route does not reveal an admin area. Pages, not a layout, because a layout does not
 * re-run on client navigation. Convex still checks the role on every admin call.
 */
export const requireAdminPageAccess = async (): Promise<void> => {
  if (!(await isCurrentUserAdmin())) notFound();
};
