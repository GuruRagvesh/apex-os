'use client';

import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { pollWhileHealthy } from '@apex/shared-auth';
import { workdayApi } from '@/lib/api';

/**
 * Quick meetings: whether the details form is open. Resume opens it straight
 * away; "Fill later" closes it, and the Meeting button then pulses until the
 * details are in (see usePendingQuickMeetings).
 */
const listeners = new Set<() => void>();
let open = false;

export function openQuickMeetingDetails() {
  open = true;
  listeners.forEach((fn) => fn());
}

export function closeQuickMeetingDetails() {
  open = false;
  listeners.forEach((fn) => fn());
}

export function useQuickMeetingDetailsOpen(): boolean {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    () => open,
    () => false,
  );
}

export type PendingQuickMeeting = { id: string; startAt: string; endAt: string; durationMinutes: number | null; note?: string | null };

export const PENDING_QUICK_MEETINGS_KEY = ['quick-meetings-pending'];

/** Quick meetings the person came back from without describing them yet. */
export function usePendingQuickMeetings() {
  const { data = [] } = useQuery<PendingQuickMeeting[]>({
    queryKey: PENDING_QUICK_MEETINGS_KEY,
    queryFn: () => workdayApi.getPendingQuickMeetings() as Promise<PendingQuickMeeting[]>,
    refetchInterval: pollWhileHealthy(60_000),
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });
  return data;
}
