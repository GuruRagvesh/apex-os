'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { workdayApi } from '@/lib/api';
import { breakMinutes, workedSeconds } from './workday-time';

/**
 * The one workday clock behind the expanded widget, the smoke timer and the
 * Settings previews. It reads the shared ['workday-today'] answer and adds no
 * polling of its own: the notification bell already refreshes that query, and
 * React Query refetches it on focus and on reconnect.
 */
export function useWorkdayClock(enabled = true, host?: Window | null) {
  const { data: today, dataUpdatedAt } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    staleTime: 30_000,
    enabled,
  });
  const [now, setNow] = useState(() => Date.now());
  const ticking = enabled && ['WORKING', 'ON_BREAK'].includes(today?.session?.status);
  const startedAt = new Date(today?.session?.startWorkAt ?? 0).getTime();
  useEffect(() => {
    if (!ticking) return;
    // Timers of the floating window when the widget is popped out: a hidden Apex tab slows its own.
    const clock = host ?? window;
    // Woken just after each second of the workday turns over, so none is skipped.
    let timer: number;
    const wait = () => { timer = clock.setTimeout(() => { setNow(Date.now()); wait(); }, 1020 - ((((Date.now() - startedAt) % 1000) + 1000) % 1000)); };
    wait();
    return () => clock.clearTimeout(timer);
  }, [ticking, startedAt, dataUpdatedAt, host]);
  const at = Math.max(now, dataUpdatedAt);
  return { today, seconds: workedSeconds(today, at, dataUpdatedAt), breaks: breakMinutes(today, at, dataUpdatedAt) };
}
