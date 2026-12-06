import { paginationOptsValidator, paginationResultValidator } from 'convex/server';
import { v, type Infer, type ObjectType } from 'convex/values';
import { categoryValidator, conditionValidator, literals } from './schema.ts';
import { requireToolOwner } from './lib/auth.ts';
import { publicQuery, userMutation, userQuery } from './lib/functions.ts';
import { clampPage } from './lib/paging.ts';
import { enforceRateLimit } from './lib/rateLimits.ts';
import { requireIsoDate } from './lib/time.ts';
import { removeListing, toolAvailability } from './lib/tools.ts';
import { appError } from './model/errors.ts';
import { AVAILABILITIES, type Availability } from './model/requests.ts';
import { toLocalDate, type IsoDate } from './model/time.ts';
import { isTrustedLender } from './model/users.ts';
import { parseToolDescription, parseToolName, type Category } from './model/validators.ts';
import type { Doc } from './_generated/dataModel';
import type { QueryCtx } from './_generated/server';

/** Listed tools the public page scans, and the most it shows. */
export const PUBLIC_SCAN_MAX = 300;
export const PUBLIC_RESULTS_MAX = 100;

const availabilityValidator = literals(AVAILABILITIES);

const toolFieldsValidator = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

/** Parses the editable fields of a tool, or throws INVALID_INPUT. */
const parseToolFields = ({
  name,
  description,
  ...rest
}: Readonly<ObjectType<typeof toolFieldsValidator>>) => {
  const parsedName = parseToolName(name);
  const parsedDescription = parseToolDescription(description);
  if (parsedName === null || parsedDescription === null) throw appError('INVALID_INPUT');
  return { ...rest, name: parsedName, description: parsedDescription };
};

/** Listed tools, newest first, optionally in one category. Always an index range. */
const listedTools = (ctx: QueryCtx, { category }: Readonly<{ category?: Category }> = {}) =>
  category === undefined
    ? ctx.db
        .query('tools')
        .withIndex('by_listing', (q) => q.eq('listing.status', 'listed'))
        .order('desc')
    : ctx.db
        .query('tools')
        .withIndex('by_listing_category', (q) =>
          q.eq('listing.status', 'listed').eq('category', category),
        )
        .order('desc');

/** Free to borrow on the day the availability was worked out for. */
const isAvailable = ({ availability }: Readonly<{ availability: Availability }>) =>
  availability === 'available';

const withAvailability = (
  ctx: QueryCtx,
  { tools, asOf }: Readonly<{ tools: readonly Doc<'tools'>[]; asOf: IsoDate }>,
) =>
  Promise.all(
    tools.map(async (tool) => ({
      tool,
      availability: await toolAvailability(ctx, { tool, asOf }),
    })),
  );

/**
 * Anyone: the names and categories of tools available on `asOf`. Nothing about owners or
 * borrowers, and no ids. The scan and the result are bounded; `truncated` says some tools
 * were not checked or not shown.
 */
export const listPublic = publicQuery({
  args: { asOf: v.string() },
  returns: v.object({
    tools: v.array(v.object({ name: v.string(), category: categoryValidator })),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const asOf = requireIsoDate(args.asOf);
    const scanned = await listedTools(ctx).take(PUBLIC_SCAN_MAX + 1);
    const checked = await withAvailability(ctx, { tools: scanned.slice(0, PUBLIC_SCAN_MAX), asOf });
    const available = checked.filter(isAvailable);
    return {
      tools: available
        .slice(0, PUBLIC_RESULTS_MAX)
        .map(({ tool: { name, category } }) => ({ name, category })),
      truncated: scanned.length > PUBLIC_SCAN_MAX || available.length > PUBLIC_RESULTS_MAX,
    };
  },
});

const toolSummaryValidator = v.object({
  toolId: v.id('tools'),
  ...toolFieldsValidator,
  availability: availabilityValidator,
});

/** The fields every signed-in view of a tool shows. Never the owner id. */
const toToolSummary = ({
  tool,
  availability,
}: Readonly<{ tool: Doc<'tools'>; availability: Availability }>): Infer<
  typeof toolSummaryValidator
> => ({
  toolId: tool._id,
  name: tool.name,
  category: tool.category,
  condition: tool.condition,
  description: tool.description,
  availability,
});

/**
 * Signed in: listed tools with availability, newest first, filterable by category. With
 * `availableOnly`, a page keeps only tools available on `asOf`, so it can be shorter than asked
 * for, or empty, while `isDone` is still false: availability comes from loans, not an index.
 */
export const list = userQuery({
  args: {
    category: v.optional(categoryValidator),
    availableOnly: v.optional(v.boolean()),
    asOf: v.string(),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(
    v.object({
      ...toolSummaryValidator.fields,
      owner: v.object({ firstName: v.string(), isTrustedLender: v.boolean() }),
      isMine: v.boolean(),
    }),
  ),
  handler: async (ctx, { category, availableOnly = false, paginationOpts, ...args }) => {
    const asOf = requireIsoDate(args.asOf);
    const result = await listedTools(ctx, { category }).paginate(clampPage(paginationOpts));
    const checked = await withAvailability(ctx, { tools: result.page, asOf });
    const shown = availableOnly ? checked.filter(isAvailable) : checked;
    const page = await Promise.all(
      shown.map(async (entry) => {
        const owner = await ctx.db.get('users', entry.tool.ownerId);
        // Users are never deleted, so a missing owner means corrupt data, not an anonymous one.
        if (owner === null) throw new Error('Tool owner not found');
        return {
          ...toToolSummary(entry),
          owner: { firstName: owner.firstName, isTrustedLender: isTrustedLender(owner) },
          isMine: entry.tool.ownerId === ctx.user._id,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Signed in: the caller's listed tools with availability, newest first. */
export const listMine = userQuery({
  args: { asOf: v.string(), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(toolSummaryValidator),
  handler: async (ctx, { paginationOpts, ...args }) => {
    const asOf = requireIsoDate(args.asOf);
    const result = await ctx.db
      .query('tools')
      .withIndex('by_owner_listing', (q) =>
        q.eq('ownerId', ctx.user._id).eq('listing.status', 'listed'),
      )
      .order('desc')
      .paginate(clampPage(paginationOpts));
    const checked = await withAvailability(ctx, { tools: result.page, asOf });
    return { ...result, page: checked.map(toToolSummary) };
  },
});

/** Signed in: lists a tool owned by the caller. Rate limited per user. */
export const create = userMutation({
  args: toolFieldsValidator,
  returns: v.id('tools'),
  handler: async (ctx, args) => {
    const fields = parseToolFields(args);
    await enforceRateLimit(ctx, { name: 'createTool', key: ctx.user._id });
    return ctx.db.insert('tools', {
      ...fields,
      ownerId: ctx.user._id,
      listing: { status: 'listed' },
      updatedAt: Date.now(),
    });
  },
});

/** Owner only, listed tools only: edits the tool's details. */
export const update = userMutation({
  args: { toolId: v.id('tools'), ...toolFieldsValidator },
  returns: v.null(),
  handler: async (ctx, { toolId, ...args }) => {
    const tool = await requireToolOwner(ctx, { toolId, userId: ctx.user._id });
    await ctx.db.patch('tools', tool._id, { ...parseToolFields(args), updatedAt: Date.now() });
    return null;
  },
});

/** Owner only, listed tools only: removes the listing. Fails while the tool is on loan. */
export const remove = userMutation({
  args: { toolId: v.id('tools') },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const tool = await requireToolOwner(ctx, { toolId, userId: ctx.user._id });
    const now = Date.now();
    await removeListing(ctx, {
      tool,
      removedBy: ctx.user._id,
      reason: 'owner_removed',
      now,
      asOf: toLocalDate(now),
    });
    return null;
  },
});
