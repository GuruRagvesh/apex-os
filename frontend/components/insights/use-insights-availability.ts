'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { insightsApi, insightsKeys } from './insights-api';

/**
 * Which insights dashboards the signed-in user may open. One request, shared
 * by the sidebar and the insights pages through the query cache.
 */
export function useInsightsAvailability() {
  const { user, hasHydrated } = useAuthStore();
  return useQuery({
    queryKey: insightsKeys.availability,
    queryFn: () => insightsApi.getAvailability(),
    enabled: hasHydrated && !!user,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
