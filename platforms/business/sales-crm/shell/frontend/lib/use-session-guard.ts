'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';

// Sales CRM — session guard (WP-20 S5).
//
// Everything cached for the Sales CRM belongs to one signed-in person. When that stops being true (another account
// signs in, the person signs out, or their workspace access ends) the cached CRM data must disappear at once and the
// person must leave the workspace. This is the one place that does it; screens no longer clean up after an account switch
// themselves. Unrelated Apex queries are never touched: only keys that start with ["sales-crm"].

export const SALES_CRM_EXIT_HREF = '/dashboard';

/** Cancels in-flight CRM reads first (so a late answer cannot repopulate the cache), then removes every CRM query. */
export async function purgeSalesCrmQueries(queryClient: Pick<QueryClient, 'cancelQueries' | 'removeQueries'>): Promise<void> {
  try { await queryClient.cancelQueries({ queryKey: ['sales-crm'] }); } catch { /* nothing to cancel */ }
  queryClient.removeQueries({ queryKey: ['sales-crm'] });
}

export interface SalesCrmSessionGuardOptions {
  /** Shows the one-line notice when the person is sent out. */
  notify?: (message: string) => void;
}

/**
 * Mount once, in the Sales CRM layout.
 *  - Any change of the signed-in account (including sign-out) purges the CRM queries.
 *  - `leaveWorkspace(message)` purges, says why, and replaces the page with Apex Home. It runs at most once per mount.
 * Dialogs and panels close because the layout stops rendering the workspace as soon as access is gone.
 */
export function useSalesCrmSessionGuard(options: SalesCrmSessionGuardOptions = {}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const leaving = useRef(false);
  const notifyRef = useRef(options.notify);
  useEffect(() => { notifyRef.current = options.notify; });

  useEffect(() => {
    // Zustand's subscribe reports every state change; only a different account id (or none) matters here.
    return useAuthStore.subscribe((state, previous) => {
      const now = state.user?.id ?? null;
      const was = previous.user?.id ?? null;
      if (now !== was) void purgeSalesCrmQueries(queryClient);
    });
  }, [queryClient]);

  const leaveWorkspace = useCallback((message: string) => {
    if (leaving.current) return;
    leaving.current = true;
    void purgeSalesCrmQueries(queryClient);
    notifyRef.current?.(message);
    router.replace(SALES_CRM_EXIT_HREF);
  }, [queryClient, router]);

  return { leaveWorkspace };
}
