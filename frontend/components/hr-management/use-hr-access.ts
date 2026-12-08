'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { api, unwrap as r } from '@apex/shared-auth';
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

/**
 * How many asset requests wait for my decision as someone's manager, for the
 * count on the My assets menu item. Asked only when My assets is switched on;
 * shares the My assets page's query, so a decision there updates the count.
 * Unknown (loading, failed, switch off) is null: no count is shown.
 */
export function useMyAssetsWaitingCount(enabled: boolean): number | null {
  const { user, hasHydrated } = useAuthStore();
  const query = useQuery({
    queryKey: ['my-assets', 'manager-pending'],
    queryFn: () => r<unknown[]>(api.get('/asset-tickets/manager-pending')),
    enabled: enabled && hasHydrated && !!user,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: false,
  });
  return Array.isArray(query.data) ? query.data.length : null;
}
