'use client';

import { useState } from 'react';
import { useQuery } from 'convex-helpers/react';
import { api } from '@/convex/_generated/api';
import { toLocalDate } from '@/convex/model/time';
import { PublicTools } from './public-tools';
import { toPublicToolsState } from './public-tools-state';

/** Loads the tools available today from Convex and shows them. */
export const PublicToolsSection = () => {
  // Fixed for the life of the page, so the query does not change under the reader.
  const [asOf] = useState(() => toLocalDate(Date.now()));
  const result = useQuery(api.tools.listPublic, { asOf });
  return <PublicTools state={toPublicToolsState(result)} />;
};
