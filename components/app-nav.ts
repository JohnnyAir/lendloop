import { HammerIcon, InboxIcon, PackageIcon, SendIcon, ShieldIcon } from 'lucide-react';

/** Where signed-in users land: after sign-in, from /app, and from the public "Browse tools" links. */
export const APP_HOME = '/app/tools';

/** The signed-in sections, in the order the sidebar lists them. */
export const APP_NAV = [
  { href: APP_HOME, label: 'Browse tools', icon: HammerIcon },
  { href: '/app/listings', label: 'My listings', icon: PackageIcon },
  { href: '/app/requests', label: 'My requests', icon: SendIcon },
  { href: '/app/incoming', label: 'Incoming requests', icon: InboxIcon },
] as const;

/** Shown only to admins. Hiding it is a courtesy: every admin function checks the role. */
export const ADMIN_NAV = [{ href: '/app/admin', label: 'Admin', icon: ShieldIcon }] as const;

/** Whether a path is in the section at `href`: the section page itself or anything below it. */
export const isInSection = (pathname: string, href: string): boolean =>
  pathname === href || pathname.startsWith(`${href}/`);

/** The label of the section a path is in (`/app/tools/x` is "Browse tools"), for the app header. */
export const toSectionLabel = (pathname: string): string | undefined =>
  [...APP_NAV, ...ADMIN_NAV].find(({ href }) => isInSection(pathname, href))?.label;
