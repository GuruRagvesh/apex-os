'use client';

import { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Menu, Search, Plus } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { workdayApi } from '@/lib/api';
import { useSocket } from '@/hooks/useSocket';
import { CommandPalette } from '@apex/apps-web/components/command-palette';
import { PersonalHighlightsTopbar } from '@apex/intelligence-dashboard';
import toast from 'react-hot-toast';
import { pollWhileHealthy } from '@apex/shared-auth';
import { NotificationBell, handleApexNotificationNew } from '@/components/notifications/NotificationBell';
import { DepartmentFilter } from '@/components/layout/DefaultDepartment';
import { CreateTicketLink } from '@apex/operations-tickets-lifecycle/components/ticket-creation-gate';

// /hrms and /sales-crm are standalone workspace pages (frontend/app/(workspaces)) —
// they no longer render inside the dashboard shell, so TopBar never mounts for them.
export function TopBar({ onOpenMenu, menuOpen = false }: { onOpenMenu?: () => void; menuOpen?: boolean } = {}) {
  const router = useRouter();
  const { user } = useAuthStore();
  const qc = useQueryClient();
  const [paletteOpen,     setPaletteOpen]     = useState(false);
  const [showWorkdayMenu, setShowWorkdayMenu] = useState(false);
  const workdayMenuRef = useRef<HTMLDivElement>(null);
  // Global keyboard shortcut: Ctrl+K / Cmd+K
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // This is an informational popover, so it should dismiss as soon as the
  // person clicks elsewhere or presses Escape. Form dialogs use the stricter
  // modal policy instead because an accidental dismissal could lose input.
  useEffect(() => {
    if (!showWorkdayMenu) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !workdayMenuRef.current?.contains(event.target)) {
        setShowWorkdayMenu(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowWorkdayMenu(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [showWorkdayMenu]);

  const { data: workdayData } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    refetchInterval: pollWhileHealthy(60000),
    staleTime: 30000,
    enabled: !!user,
  });
  const workStatus = (workdayData as any)?.session?.status ?? 'OFFLINE';

  // Real-time socket: bump count + toast when a new notification arrives
  useSocket({
    onNotificationNew: ({ notification }) => handleApexNotificationNew(qc, notification),
    onLeaveStatusChanged: ({ status }) => {
      const word = status === 'APPROVED' ? 'approved ✓' : 'rejected';
      toast(`Leave request ${word}`, {
        icon: status === 'APPROVED' ? '✅' : '❌',
        duration: 5000,
      });
    },
  });

  const workStatusColor =
    workStatus === 'WORKING' ? '#10B981' :
    workStatus === 'ON_BREAK' ? '#F97316' :
    workStatus === 'IDLE' ? '#FBBF24' :
    workStatus === 'ON_LEAVE' ? '#3B82F6' :
    '#94A3B8';

  const workStatusLabel =
    workStatus === 'WORKING' ? 'Working' :
    workStatus === 'ON_BREAK' ? 'On break' :
    workStatus === 'IDLE' ? 'Idle' :
    workStatus === 'ON_LEAVE' ? 'On Leave' :
    workStatus === 'LOGGED_OUT' ? 'Ended' : 'Not started'; // never "Offline": it read as a lost connection

  const desktopSearchTrigger = (
    <button
      onClick={() => setPaletteOpen(true)}
      className="hidden sm:flex w-full max-w-xl items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs transition-colors"
      style={{
        backgroundColor: 'var(--bg-tertiary)',
        color: 'var(--text-secondary)',
        border: '1px solid var(--border-primary)',
      }}
    >
      <span className="flex items-center gap-2">
        <Search size={13} />
        <span>Search…</span>
      </span>
    </button>
  );

  return (
    <>
    <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    <header
      className="sticky top-0 z-30 flex h-16 flex-shrink-0 items-center gap-3 px-3 sm:px-6"
      style={{
        backgroundColor: 'var(--bg-secondary)',
        borderBottom: '1px solid var(--border-subtle)',
        backdropFilter: 'blur(12px)',
      }}
    >
      {/* Phone menu button: opens the navigation drawer below 768px. */}
      {onOpenMenu && (
        <button
          type="button"
          onClick={onOpenMenu}
          className="md:hidden p-2 -ml-1 rounded-xl flex-shrink-0"
          style={{ color: 'var(--text-primary)' }}
          aria-label="Open navigation menu"
          aria-controls="apex-sidebar"
          aria-expanded={menuOpen}
          data-apex-menu-button
        >
          <Menu size={20} />
        </button>
      )}

      <Link
        href="/dashboard"
        className="flex flex-shrink-0 items-center gap-2.5 rounded-xl transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ outlineColor: 'var(--accent)' }}
        title="TechnoEdge Learning Services"
        aria-label="Go to dashboard"
      >
        <span className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl">
          <Image src="/brand/technoedge-logo.png" alt="TechnoEdge" width={56} height={56} className="h-full w-full object-contain" priority />
        </span>
        <span className="hidden min-w-0 max-w-[13rem] xl:block">
          <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>TechnoEdge Learning Services</span>
        </span>
      </Link>

      {/* The command bar keeps global search in the visual centre on every page. */}
      <div className="flex min-w-0 flex-1 justify-center">
        {desktopSearchTrigger}
      </div>

      {/* Right: immediate work actions. Personal account controls live in the sidebar. */}
      <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
        {/* Global search on phones (the labelled trigger below is hidden there) */}
        <button
          onClick={() => setPaletteOpen(true)}
          className="sm:hidden p-2 rounded-xl"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Search"
        >
          <Search size={16} />
        </button>
        <CreateTicketLink
          href="/tickets/new"
          className="hidden h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 sm:inline-flex"
        >
          <Plus size={16} />
          {/* Icon only on narrower screens, so the search bar keeps its room. */}
          <span className="sr-only xl:not-sr-only">New ticket</span>
        </CreateTicketLink>
        <DepartmentFilter />
        {user && <PersonalHighlightsTopbar role={typeof user.role === 'string' ? user.role : (user.role as any)?.name ?? ''} />}
        {/* Keep the compact workday state in the header; detailed attendance remains on Home. */}
        <div ref={workdayMenuRef} className="relative">
          <button
            onClick={() => setShowWorkdayMenu((value) => !value)}
            aria-expanded={showWorkdayMenu}
            aria-controls="topbar-workday-menu"
            className="flex items-center gap-1.5 rounded-xl px-2 py-2 transition-colors"
            style={{ color: 'var(--text-secondary)' }}
            onMouseEnter={(event) => (event.currentTarget.style.backgroundColor = 'var(--bg-tertiary)')}
            onMouseLeave={(event) => (event.currentTarget.style.backgroundColor = 'transparent')}
            title="Workday status"
          >
            <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: workStatusColor }} />
            <span className="hidden text-xs sm:inline" style={{ color: 'var(--text-primary)' }}>{workStatusLabel}</span>
          </button>

          {showWorkdayMenu && (
            <div
              id="topbar-workday-menu"
              className="absolute right-0 top-10 z-50 w-52 rounded-xl p-3"
              style={{ backgroundColor: 'var(--surface-elevated)', border: '1px solid var(--border-primary)', boxShadow: 'var(--shadow-lg)' }}
            >
              <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-tertiary)' }}>Workday</p>
              <p className="mb-3 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                {workStatusLabel}
              </p>
              <button
                onClick={() => { setShowWorkdayMenu(false); router.push('/dashboard'); }}
                className="w-full text-center text-xs hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                Go to Home
              </button>
            </div>
          )}
        </div>

        {/* Notifications bell (shared component, WP-20 S4) */}
        <NotificationBell />

      </div>
    </header>
    </>
  );
}
