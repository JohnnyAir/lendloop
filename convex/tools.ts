import { paginationOptsValidator, paginationResultValidator } from 'convex/server';
import { v } from 'convex/values';
import { categoryValidator, conditionValidator } from './schema.ts';
import { publicQuery, userMutation, userQuery } from './lib/functions.ts';
import { enforceRateLimit } from './lib/rateLimits.ts';
import {
  removeListing,
  requireIsoDate,
  requireOwnListedTool,
  toolAvailability,
} from './lib/tools.ts';
import { appError } from './model/errors.ts';
import { AVAILABILITIES } from './model/requests.ts';
import { toLocalDate, type IsoDate } from './model/time.ts';
import { FALLBACK_FIRST_NAME } from './model/users.ts';
import { parseToolDescription, parseToolName, type Category } from './model/validators.ts';
import type { Doc } from './_generated/dataModel';
import type { QueryCtx } from './_generated/server';

/** Listed tools the public page scans, and the most it shows. */
export const PUBLIC_SCAN_MAX = 300;
export const PUBLIC_RESULTS_MAX = 100;

const availabilityValidator = v.union(...AVAILABILITIES.map((value) => v.literal(value)));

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
}: Readonly<{
  name: string;
  category: Doc<'tools'>['category'];
  condition: Doc<'tools'>['condition'];
  description: string;
}>) => {
  const parsedName = parseToolName(name);
  const parsedDescription = parseToolDescription(description);
  if (parsedName === null || parsedDescription === null) throw appError('INVALID_INPUT');
  return { ...rest, name: parsedName, description: parsedDescription };
};

const listedTools = (ctx: QueryCtx, category: Category | undefined) =>
  ctx.db
    .query('tools')
    .withIndex('by_listing_category', (q) =>
      category === undefined
        ? q.eq('listing.status', 'listed')
        : q.eq('listing.status', 'listed').eq('category', category),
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
    const scanned = await listedTools(ctx, undefined).take(PUBLIC_SCAN_MAX + 1);
    const candidates = scanned.slice(0, PUBLIC_SCAN_MAX);
    const availabilities = await Promise.all(
      candidates.map((tool) => toolAvailability(ctx, { tool, asOf })),
    );
    const available = candidates.filter((_tool, index) => availabilities[index] === 'available');
    return {
      tools: available
        .slice(0, PUBLIC_RESULTS_MAX)
        .map(({ name, category }) => ({ name, category })),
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
const toToolSummary = async (ctx: QueryCtx, tool: Doc<'tools'>, asOf: IsoDate) => ({
  toolId: tool._id,
  name: tool.name,
  category: tool.category,
  condition: tool.condition,
  description: tool.description,
  availability: await toolAvailability(ctx, { tool, asOf }),
});

/** Signed in: listed tools with availability, filterable by category, one page at a time. */
export const list = userQuery({
  args: {
    category: v.optional(categoryValidator),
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
  handler: async (ctx, { category, paginationOpts, ...args }) => {
    const asOf = requireIsoDate(args.asOf);
    const result = await listedTools(ctx, category).paginate(paginationOpts);
    const page = await Promise.all(
      result.page.map(async (tool) => {
        const owner = await ctx.db.get('users', tool.ownerId);
        return {
          ...(await toToolSummary(ctx, tool, asOf)),
          owner: {
            firstName: owner?.firstName ?? FALLBACK_FIRST_NAME,
            isTrustedLender: owner?.trustedLender !== undefined,
          },
          isMine: tool.ownerId === ctx.user._id,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Signed in: the caller's listed tools with availability, one page at a time. */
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
      .paginate(paginationOpts);
    const page = await Promise.all(result.page.map((tool) => toToolSummary(ctx, tool, asOf)));
    return { ...result, page };
  },
});

/** Signed in: lists a tool owned by the caller. Rate limited per user. */
export const create = userMutation({
  args: toolFieldsValidator,
  returns: v.id('tools'),
  handler: async (ctx, args) => {
    const fields = parseToolFields(args);
    await enforceRateLimit(ctx, { name: 'createTool', key: ctx.user._id });
    const now = Date.now();
    return ctx.db.insert('tools', {
      ...fields,
      ownerId: ctx.user._id,
      listing: { status: 'listed' },
      updatedAt: now,
    });
  },
});

/** Owner only, listed tools only: edits the tool's details. */
export const update = userMutation({
  args: { toolId: v.id('tools'), ...toolFieldsValidator },
  returns: v.null(),
  handler: async (ctx, { toolId, ...args }) => {
    const tool = await requireOwnListedTool(ctx, { toolId, userId: ctx.user._id });
    await ctx.db.patch('tools', tool._id, { ...parseToolFields(args), updatedAt: Date.now() });
    return null;
  },
});

/** Owner only, listed tools only: removes the listing. Fails while a loan is in progress. */
export const remove = userMutation({
  args: { toolId: v.id('tools') },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const tool = await requireOwnListedTool(ctx, { toolId, userId: ctx.user._id });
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
