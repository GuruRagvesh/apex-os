'use client';
// Analytics -> Team: Today (Weekly overview and Approvals come later). Behind
// the analytics.team switch, off by default: TeamShell shows "not available"
// until the server says this person may see it.
import { TeamShell } from '@/components/work-analytics/work-shell';
import { TeamTab } from '@/components/work-analytics/team/team-tab';

export default function TeamPage() {
  return (
    <TeamShell>
      <TeamTab />
    </TeamShell>
  );
}
