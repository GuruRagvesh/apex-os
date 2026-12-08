'use client';
// Analytics -> Team. Built in its own PR; until then the server's scope only.
import { BeingBuilt, TeamShell } from '@/components/work-analytics/work-shell';

export default function TeamPage() {
  return (
    <TeamShell>
      <BeingBuilt team view="today" />
    </TeamShell>
  );
}
