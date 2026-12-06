/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as automation from "../automation.js";
import type * as crons from "../crons.js";
import type * as env from "../env.js";
import type * as http from "../http.js";
import type * as lib_activity from "../lib/activity.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_functions from "../lib/functions.js";
import type * as lib_paging from "../lib/paging.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_requests from "../lib/requests.js";
import type * as lib_time from "../lib/time.js";
import type * as lib_tools from "../lib/tools.js";
import type * as lib_users from "../lib/users.js";
import type * as lib_webhooks from "../lib/webhooks.js";
import type * as model_activity from "../model/activity.js";
import type * as model_delivery from "../model/delivery.js";
import type * as model_errors from "../model/errors.js";
import type * as model_notifications from "../model/notifications.js";
import type * as model_requests from "../model/requests.js";
import type * as model_seed from "../model/seed.js";
import type * as model_signing from "../model/signing.js";
import type * as model_text from "../model/text.js";
import type * as model_time from "../model/time.js";
import type * as model_users from "../model/users.js";
import type * as model_validators from "../model/validators.js";
import type * as model_webhooks from "../model/webhooks.js";
import type * as n8n from "../n8n.js";
import type * as requests from "../requests.js";
import type * as seed from "../seed.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  automation: typeof automation;
  crons: typeof crons;
  env: typeof env;
  http: typeof http;
  "lib/activity": typeof lib_activity;
  "lib/auth": typeof lib_auth;
  "lib/functions": typeof lib_functions;
  "lib/paging": typeof lib_paging;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/requests": typeof lib_requests;
  "lib/time": typeof lib_time;
  "lib/tools": typeof lib_tools;
  "lib/users": typeof lib_users;
  "lib/webhooks": typeof lib_webhooks;
  "model/activity": typeof model_activity;
  "model/delivery": typeof model_delivery;
  "model/errors": typeof model_errors;
  "model/notifications": typeof model_notifications;
  "model/requests": typeof model_requests;
  "model/seed": typeof model_seed;
  "model/signing": typeof model_signing;
  "model/text": typeof model_text;
  "model/time": typeof model_time;
  "model/users": typeof model_users;
  "model/validators": typeof model_validators;
  "model/webhooks": typeof model_webhooks;
  n8n: typeof n8n;
  requests: typeof requests;
  seed: typeof seed;
  tools: typeof tools;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
