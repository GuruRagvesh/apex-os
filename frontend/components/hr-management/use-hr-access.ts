'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { hrApi, hrKeys } from './hr-api';

/**
 * What the signed-in person may see of HR Management and My assets, decided on
 * the server from the feature switches and their scope. One request, shared by
 * the sidebar and the pages through the query cache. While it loads or if it
 * fails, nothing new is shown: the app looks exactly as it did before.
 */
export function useHrAccess() {
  const { user, hasHydrated } = useAuthStore();
  return useQuery({
    queryKey: hrKeys.access,
    queryFn: () => hrApi.getAccess(),
    enabled: hasHydrated && !!user,
    staleTime: 5 * 60_000,
    retry: false,
    // Never kept in the browser's saved cache: a switch turned off must take effect on the next load.
    meta: { persist: false },
  });
}
