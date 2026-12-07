'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/auth.store';
import { useTheme } from '@apex/shared-utilities/use-theme';
import { applyDisplayPreferences, readAppearancePreference, resolveTheme } from '@apex/shared-utilities/appearance-preferences';
import { settingsApi } from '@/lib/api';
import { loginUrlFor } from '@/lib/return-path';
import { Sidebar } from '@/components/layout/sidebar';
import { RetiredPageRedirect } from '@/components/hr-management/retired-page-redirect';
import { TopBar } from '@/components/layout/topbar';
import { PageCrumbProvider } from '@apex/shared-ui';
import { LoginUnreadPanel } from '@/components/notifications/LoginUnreadPanel';
import { ColdStartBanner } from '@apex/apps-web/components/cold-start-banner';
import { QuickActionPalette } from '@apex/shared-ui/components/QuickActionPalette';
import { useTicketCreationGate } from '@apex/operations-tickets-lifecycle/components/ticket-creation-gate';
import { ActiveReviewBanner } from '@apex/operations-tickets-lifecycle/components/active-review-banner';
import { DesktopNotificationManager } from '@/components/notifications/DesktopNotificationManager';
import { WorkPauseGuard } from '@/components/workday/WorkPauseGuard';
import { MeetingInviteCenter } from '@/components/workday/MeetingInviteCenter';
import { QuickMeetingCenter } from '@/components/workday/QuickMeetingCenter';
import { AnnouncementOverlayGuard } from '@/components/announcements/AnnouncementOverlayGuard';
import { BreakWarningCenter } from '@/components/notifications/BreakWarningCenter';
import { PhoneWorkdayPrompt } from '@/components/workday/PhoneWorkdayPrompt';
import { WorkdayWidget } from '@/components/workday/widget/WorkdayWidget';
import { syncStoredOwner } from '@apex/operations-tickets-lifecycle/shared/ticket-nav-state';
import {
  Ticket, CalendarDays, AlertTriangle, FolderKanban,
  Activity, LogIn,
} from 'lucide-react';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user, hasHydrated } = useAuthStore();
  const { setCompanyDefaults } = useTheme(user?.id);
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const roleName = (user?.role as any)?.name ?? user?.role ?? '';
  const isLeadOrAbove = ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  const isManagerOrAbove = ['MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  const ticketGate = useTicketCreationGate({ enabled: hasHydrated && isAuthenticated });

  // Only decide auth AFTER the persisted store has rehydrated from localStorage.
  // Redirecting while hasHydrated is false is what logged users out on every refresh:
  // on first render the store is empty, so the old check fired /login before the
  // saved token loaded. Every other auth consumer in the app already waits on this flag.
  useEffect(() => {
    // Signed out on a deep link (e.g. "Fill now" in an asset form email): come back to it after sign-in.
    if (hasHydrated && !isAuthenticated) router.replace(loginUrlFor(`${window.location.pathname}${window.location.search}`));
  }, [hasHydrated, isAuthenticated, router]);

  useEffect(() => {
    if (!hasHydrated || !isAuthenticated) return;
    applyDisplayPreferences(user?.id);
    settingsApi.getCompany().then((company: any) => {
      const theme = company?.defaultTheme === 'john-wick-dark' ? 'john-wick-dark' : 'technoedge-light';
      const accent = ['royal-blue', 'emerald', 'violet', 'gold', 'crimson', 'slate'].includes(company?.defaultAccent)
        ? company.defaultAccent : 'royal-blue';
      setCompanyDefaults(theme, accent);
    }).catch(() => { /* A saved device preference still works offline. */ });
  }, [hasHydrated, isAuthenticated, setCompanyDefaults, user?.id]);

  useEffect(() => {
    if (!hasHydrated || !isAuthenticated || !user?.id) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const syncDeviceTheme = () => {
      if (readAppearancePreference(user.id, 'theme') === 'system') {
        document.documentElement.setAttribute('data-theme', resolveTheme('system'));
      }
    };
    media.addEventListener('change', syncDeviceTheme);
    return () => media.removeEventListener('change', syncDeviceTheme);
  }, [hasHydrated, isAuthenticated, user?.id]);

  // Saved page state (filters, scroll, New Ticket draft) belongs to one user:
  // keep only the signed-in user's fresh entries; with nobody signed in, none.
  useEffect(() => {
    if (!hasHydrated) return;
    try { syncStoredOwner(window.sessionStorage, isAuthenticated ? user?.id : null, Date.now()); } catch { /* storage blocked */ }
  }, [hasHydrated, isAuthenticated, user?.id]);

  // Alt+K shortcut for Quick Action Palette (Ctrl+K is taken by CommandPalette in TopBar)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Show the spinner while the store is still rehydrating (auth unknown) or while an
  // unauthenticated user is being redirected — protected content is never rendered
  // without a confirmed session, so route protection is unchanged.
  if (!hasHydrated || !isAuthenticated) {
    return (
      // Some browser extensions add private attributes (for example `rtrvr-ls`)
      // to the first visible application node before React hydrates it. The
      // spinner has no dynamic server/client attributes of its own, so ignore
      // only that external mutation here instead of hiding warnings throughout
      // the authenticated dashboard tree.
      <div suppressHydrationWarning className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  const paletteActions = [
    ...(!ticketGate.allowed ? [] : [{
      id: 'new-ticket',
      label: 'Create New Ticket',
      description: 'Open a new support or task ticket',
      icon: <Ticket size={15} />,
      shortcut: 'N',
      category: 'tickets',
      onClick: () => router.push('/tickets/new'),
    }]),
    {
      id: 'due-today',
      label: 'View Due Today',
      description: 'Tickets due today in your scope',
      icon: <CalendarDays size={15} />,
      shortcut: 'D',
      category: 'tickets',
      onClick: () => router.push('/tickets?filter=due-today'),
    },
    {
      id: 'high-priority',
      label: isLeadOrAbove ? 'High Priority Tickets' : 'My High Priority Tickets',
      description: isLeadOrAbove ? 'View high priority items in your scope' : 'View your high priority work',
      icon: <AlertTriangle size={15} />,
      category: 'tickets',
      onClick: () => router.push('/tickets?priority=HIGH'),
    },
    isLeadOrAbove
      ? {
        id: 'leave-review',
        label: 'Review Leave Requests',
        description: 'Leave requests and approvals in your scope',
        icon: <CalendarDays size={15} />,
        shortcut: 'L',
        category: 'hr',
        onClick: () => router.push('/leave'),
      }
      : {
        id: 'leave-self',
        label: 'Apply or View Leave',
        description: 'Open your own leave requests',
        icon: <CalendarDays size={15} />,
        shortcut: 'L',
        category: 'hr',
        onClick: () => router.push('/leave'),
      },
    {
      id: 'projects',
      label: 'Open Projects',
      description: 'View projects available to your role',
      icon: <FolderKanban size={15} />,
      shortcut: 'P',
      category: 'projects',
      onClick: () => router.push('/projects'),
    },
    ...(isLeadOrAbove ? [{
      id: 'team',
      label: 'Check Team Availability',
      description: 'Open roster and live team status',
      icon: <Activity size={15} />,
      category: 'team',
      onClick: () => router.push('/team'),
    }] : []),
    ...(isLeadOrAbove ? [{
      id: 'activity',
      label: isManagerOrAbove ? 'Activity Log' : 'Team Activity Log',
      description: 'View scoped operational activity',
      icon: <Activity size={15} />,
      category: 'workday',
      onClick: () => router.push('/admin/activity'),
    }] : []),
    {
      id: 'login',
      label: 'Start Workday',
      description: 'Log in to start your working session',
      icon: <LogIn size={15} />,
      category: 'workday',
      onClick: () => router.push('/dashboard'),
    },
  ];

  return (
    <div className="flex h-screen overflow-hidden" style={{ backgroundColor: 'var(--bg-primary)' }}>
      <RetiredPageRedirect />
      <Sidebar mobileOpen={mobileNavOpen} onMobileClose={() => setMobileNavOpen(false)} />
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <TopBar onOpenMenu={() => setMobileNavOpen(true)} menuOpen={mobileNavOpen} />
        {/* While the viewer's own review timer runs (from the ledger), on every page */}
        <ActiveReviewBanner />
        {/* One frame for every page: the same side margins (16 / 24 / 32px) and the same left edge; content stops growing at 1600px. */}
        <main id="apex-main-content" className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8 lg:py-6"><div className="apex-page-frame w-full max-w-[1600px]"><PageCrumbProvider>{children}</PageCrumbProvider></div></main>
      </div>
      <ColdStartBanner />
      {/* New command palette — Alt+K */}
      <QuickActionPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={paletteActions}
      />
      {/* Device push opt-in. Reminder timing and delivery are owned by the backend. */}
      <DesktopNotificationManager />
      <WorkdayWidget />
      <WorkPauseGuard />
      <MeetingInviteCenter />
      <QuickMeetingCenter />
      {/* Right after sign-in: every unread notification, one below the other. */}
      <LoginUnreadPanel />
      <AnnouncementOverlayGuard />
      <BreakWarningCenter />
      {/* Phones only. Mounted last and waits while any dialog above is open. */}
      <PhoneWorkdayPrompt />
    </div>
  );
}
