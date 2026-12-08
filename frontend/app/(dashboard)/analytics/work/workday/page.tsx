'use client';
// Analytics -> Work and Productivity -> Workday. Built in its own PR; until then the server's scope only.
import { BeingBuilt } from '@/components/work-analytics/work-shell';

export default function WorkdayPage() {
  return <BeingBuilt tab="workday" view="overview" />;
}
