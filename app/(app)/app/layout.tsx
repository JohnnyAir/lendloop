import type { ReactNode } from 'react';
import { CurrentUserGate } from '@/features/account/current-user-gate';

// proxy.ts already redirects signed-out visitors; data access is authorized in Convex.
const SignedInLayout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <CurrentUserGate>{children}</CurrentUserGate>
);

export default SignedInLayout;
