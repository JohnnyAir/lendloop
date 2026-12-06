import { useEffect, useState } from 'react';

/** How often relative times such as "2 minutes ago" are refreshed. */
const NOW_REFRESH_MS = 60_000;

/** The current time in ms, refreshed every minute. Call it once per page and pass it down. */
export const useNow = (): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, NOW_REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return now;
};
