import { auth } from '@clerk/nextjs/server';
import { fetchQuery } from 'convex/nextjs';
import { api } from '@/convex/_generated/api';
import { toErrorCode } from '@/convex/model/errors';

/** Whether the signed-in caller is an admin; unknown callers are not, other failures throw. */
export const isCurrentUserAdmin = async (): Promise<boolean> => {
  const token = await (await auth()).getToken({ template: 'convex' });
  if (token === null) return false;
  try {
    const { role } = await fetchQuery(api.users.getCurrent, {}, { token });
    return role === 'admin';
  } catch (error) {
    // No user row yet: the account gate has not created it, so they cannot be an admin.
    if (toErrorCode(error) === 'UNAUTHENTICATED') return false;
    throw error;
  }
};
