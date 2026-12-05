'use client';

// Old review link (notifications, Sales CRM access panel). When HR Management →
// Attendance is switched on for this person, it opens Attendance → Requests;
// otherwise it opens the Attendance Console's reviews tab, as before.
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useHrAccess } from '@/components/hr-management/use-hr-access';
import { HR_TABS } from '@/components/hr-management/hr-nav';

export default function AttendanceReviewsPage() {
  const router = useRouter();
  const access = useHrAccess();

  useEffect(() => {
    if (access.isLoading) return;
    if (access.data?.tabs?.attendance) {
      router.replace(`${HR_TABS.find((t) => t.key === 'attendance')!.href}#requests`);
      return;
    }
    const search = new URLSearchParams(window.location.search);
    const params = new URLSearchParams({ tab: 'reviews' });
    for (const k of ['scope', 'mode']) {
      const v = search.get(k);
      if (v) params.set(k, v);
    }
    router.replace(`/attendance/admin?${params.toString()}`);
  }, [access.isLoading, access.data, router]);

  return <p style={{ padding: 24 }}>Opening requests…</p>;
}
