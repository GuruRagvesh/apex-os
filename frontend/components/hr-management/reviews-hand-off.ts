'use client';

// Review links (/attendance/reviews and the notification links) land on the
// Attendance Console's reviews tab through a server redirect, unchanged. The
// login token lives only in the browser, so the server cannot see this
// person's switches; when HR Management → Attendance is on for them, the
// Console hands the landing on to Attendance → Requests here instead. With
// the switch off nothing happens.
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { HR_TABS } from './hr-nav';
import { useHrAccess } from './use-hr-access';

export const HR_REQUESTS_HREF = `${HR_TABS.find((t) => t.key === 'attendance')!.href}#requests`;

/** Where a Console landing should go instead, or null to stay. */
export function reviewsHandOffTarget(input: { initialTab: string; reload: boolean; attendanceOn: boolean | undefined }): string | null {
  if (input.initialTab !== 'reviews' || input.reload) return null;
  return input.attendanceOn === true ? HR_REQUESTS_HREF : null;
}

function wasReload(): boolean {
  const nav = typeof performance !== 'undefined' ? performance.getEntriesByType?.('navigation')[0] : undefined;
  return (nav as PerformanceNavigationTiming | undefined)?.type === 'reload';
}

/** Runs once per Console load, with the tab it opened on. */
export function useReviewsHandOff(initialTab: string) {
  const router = useRouter();
  const access = useHrAccess();
  const done = useRef(false);
  useEffect(() => {
    // Wait for an answer (the query is idle until sign-in is restored).
    if (done.current || (access.data === undefined && !access.isError)) return;
    done.current = true;
    const target = reviewsHandOffTarget({ initialTab, reload: wasReload(), attendanceOn: access.data?.tabs?.attendance });
    if (target) router.replace(target);
  }, [access.data, access.isError, initialTab, router]);
}
