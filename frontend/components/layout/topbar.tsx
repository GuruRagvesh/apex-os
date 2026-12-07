'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Menu, Search } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { useQueryClient } from '@tanstack/react-query';
import { useSocket } from '@/hooks/useSocket';
import { CommandPalette } from '@apex/apps-web/components/command-palette';
import { PersonalHighlightsTopbar } from '@apex/intelligence-dashboard';
import toast from 'react-hot-toast';
import { NotificationBell, handleApexNotificationNew } from '@/components/notifications/NotificationBell';
import { DepartmentFilter } from '@/components/layout/DefaultDepartment';

// /hrms and /sales-crm are standalone workspace pages (frontend/app/(workspaces)) —
// they no longer render inside the dashboard shell, so TopBar never mounts for them.
export function TopBar({ onOpenMenu, menuOpen = false }: { onOpenMenu?: () => void; menuOpen?: boolean } = {}) {
  const { user } = useAuthStore();
  const qc = useQueryClient();
  const [paletteOpen,     setPaletteOpen]     = useState(false);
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

      {/* The command bar keeps global search beside the company name on every page. */}
      <div className="flex min-w-0 flex-1 justify-center lg:justify-start lg:pl-10">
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
        <DepartmentFilter />
        {user && <PersonalHighlightsTopbar role={typeof user.role === 'string' ? user.role : (user.role as any)?.name ?? ''} />}
        {/* Notifications bell (shared component, WP-20 S4). Its colour is the person's work status. */}
        <NotificationBell />

      </div>
    </header>
    </>
  );
}
