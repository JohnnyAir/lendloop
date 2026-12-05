import { toHttpOrigin } from './security-headers.ts';

/**
 * The Convex deployment URL the browser connects to. Fails closed with an error naming the
 * variable when it is missing or not an http(s) URL.
 */
export const readPublicConvexUrl = (value: string | undefined): string => {
  if (value === undefined || toHttpOrigin(value) === null) {
    throw new Error('Environment variable NEXT_PUBLIC_CONVEX_URL is not set to an http(s) URL.');
  }
  return value;
};
