'use client';

// APEX WORKFORCE › Activity log (owner, 14 Dec 2026): the Activity log page on its own, without
// the Settings tabs around it. Same people as the Settings tab: team lead and up. The Settings
// tab (/settings?tab=activity-log) still works for old links.
import { useAuthStore } from '@apex/core-identity';
import { ActivityLogScreen } from '@apex/system-audit';

const LEADS = ['MANAGER', 'TEAM_LEAD', 'ADMIN', 'SUPER_ADMIN'];

export default function ActivityLogPage() {
  const { user, hasHydrated } = useAuthStore();
  if (!hasHydrated) return null;
  const role = (user?.role as { name?: string } | undefined)?.name ?? (typeof user?.role === 'string' ? user.role : '');
  if (!LEADS.includes(role)) {
    return <p className="p-6 text-[14px] text-[var(--text-secondary)]">This page is not available for your account.</p>;
  }
  return (
    <div className="apex-green-section">
      <ActivityLogScreen />
    </div>
  );
}
