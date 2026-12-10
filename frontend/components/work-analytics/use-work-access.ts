'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { workApi, workKeys } from './work-api';

/**
 * What the signed-in person may see of Work and Productivity and Team, decided
 * on the server from the switches and their scope. While it loads or if it
 * fails, nothing new is shown: the app looks exactly as before.
 */
export function useWorkAccess() {
  const { user, hasHydrated } = useAuthStore();
  return useQuery({
    queryKey: workKeys.access,
    queryFn: () => workApi.getAccess(),
    enabled: hasHydrated && !!user,
    staleTime: 5 * 60_000,
    retry: false,
    // Never kept in the browser's saved cache: a switch turned off must take effect on the next load.
    meta: { persist: false },
  });
}
