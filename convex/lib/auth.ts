import type { Auth, UserIdentity } from 'convex/server';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { appError } from '../model/errors.ts';
import type { Party } from '../model/requests.ts';

/** The verified identity of the caller, or UNAUTHENTICATED. */
export const requireIdentity = async (ctx: Readonly<{ auth: Auth }>): Promise<UserIdentity> => {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) throw appError('UNAUTHENTICATED');
  return identity;
};

/** The caller's user row, matched by token identifier only. */
export const findUserByIdentity = (
  ctx: QueryCtx,
  { tokenIdentifier }: Pick<UserIdentity, 'tokenIdentifier'>,
): Promise<Doc<'users'> | null> =>
  ctx.db
    .query('users')
    .withIndex('by_token', (q) => q.eq('tokenIdentifier', tokenIdentifier))
    .unique();

/**
 * The signed-in caller's user row. A caller whose row does not exist yet (before
 * `users.ensureCurrent`) is treated as signed out.
 */
export const requireUser = async (ctx: QueryCtx): Promise<Doc<'users'>> => {
  const user = await findUserByIdentity(ctx, await requireIdentity(ctx));
  if (user === null) throw appError('UNAUTHENTICATED');
  return user;
};

/** True when the user row holds the admin role. The only place the admin rule is written. */
export const isAdmin = (user: Doc<'users'>): boolean => user.role === 'admin';

/** True when the user is the request's owner or borrower. */
const isRequestParty = (request: Doc<'borrowRequests'>, userId: Id<'users'>): boolean =>
  request.ownerId === userId || request.borrowerId === userId;

/** The caller's user row if it holds the admin role now; the role is read on every call. */
export const requireAdmin = async (ctx: QueryCtx): Promise<Doc<'users'>> => {
  const user = await requireUser(ctx);
  if (!isAdmin(user)) throw appError('FORBIDDEN');
  return user;
};

/**
 * The tool if it is listed and the given user owns it. Anything else, including a tool that
 * does not exist, is NOT_FOUND, so a caller cannot probe for other users' tools.
 */
export const requireToolOwner = async (
  ctx: QueryCtx,
  { toolId, userId }: Readonly<{ toolId: Id<'tools'>; userId: Id<'users'> }>,
): Promise<Doc<'tools'>> => {
  const tool = await ctx.db.get('tools', toolId);
  if (tool?.ownerId !== userId || tool.listing.status !== 'listed') throw appError('NOT_FOUND');
  return tool;
};

/**
 * The request if the given user is the named party to it. Someone who is not a party gets
 * NOT_FOUND, so requests cannot be probed; the other party gets FORBIDDEN.
 */
export const requireRequestParty = async (
  ctx: QueryCtx,
  {
    requestId,
    userId,
    party,
  }: Readonly<{ requestId: Id<'borrowRequests'>; userId: Id<'users'>; party: Party }>,
): Promise<Doc<'borrowRequests'>> => {
  const request = await ctx.db.get('borrowRequests', requestId);
  if (request === null || !isRequestParty(request, userId)) throw appError('NOT_FOUND');
  const partyId = party === 'owner' ? request.ownerId : request.borrowerId;
  if (partyId !== userId) throw appError('FORBIDDEN');
  return request;
};

/**
 * The request if the given user is a party to it or an admin. Anyone else gets NOT_FOUND, so
 * requests cannot be probed.
 */
export const requireRequestViewer = async (
  ctx: QueryCtx,
  { requestId, user }: Readonly<{ requestId: Id<'borrowRequests'>; user: Doc<'users'> }>,
): Promise<Doc<'borrowRequests'>> => {
  const request = await ctx.db.get('borrowRequests', requestId);
  if (request === null || !(isRequestParty(request, user._id) || isAdmin(user))) {
    throw appError('NOT_FOUND');
  }
  return request;
};
