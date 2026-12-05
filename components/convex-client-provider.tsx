'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { ConvexReactClient } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';

type ConvexClientProviderProps = Readonly<{ convexUrl: string; children: ReactNode }>;

/** Connects Convex to the signed-in Clerk session, sending its "convex" template token. */
export const ConvexClientProvider = ({ convexUrl, children }: ConvexClientProviderProps) => {
  const [client] = useState(() => new ConvexReactClient(convexUrl));
  return (
    <ConvexProviderWithClerk client={client} useAuth={useAuth}>
      {children}
    </ConvexProviderWithClerk>
  );
};
