'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { insightsApi, insightsKeys } from './insights-api';

/**
 * Which Insights tabs the signed-in person may open (by role only; the
 * dashboards are always on). One request, shared by the sidebar and the
 * Insights page through the query cache.
 */
export function useInsightsAccess() {
  const { user, hasHydrated } = useAuthStore();
  return useQuery({
    queryKey: insightsKeys.access,
    queryFn: () => insightsApi.getAccess(),
    enabled: hasHydrated && !!user,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
