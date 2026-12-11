'use client';
// Analytics -> Work and Productivity -> Workday. The shell (WpShell, in the
// area's layout) checks access and the switch; this renders the tab.
import { WorkdayTab } from '@/components/work-analytics/workday/workday-tab';

export default function WorkdayPage() {
  return <WorkdayTab />;
}
