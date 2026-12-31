'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AlertCircle, Bell, CheckCheck, Clock3, Handshake, Info, Loader2, Menu, PartyPopper, Search, Star, X } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { notificationsApi } from '@/lib/api';
import { formatRelativeTime } from '@apex/shared-utilities';
import { useSocket } from '@/hooks/useSocket';
import { CommandPalette } from '@apex/apps-web/components/command-palette';
import { QuickAccessTopbar } from '@apex/intelligence-dashboard';
import toast from 'react-hot-toast';
import { pollWhileHealthy } from '@apex/shared-auth';
import { DepartmentFilter } from '@/components/layout/DefaultDepartment';
import { DayNightToggle, hasNightColours } from '@/components/layout/day-night-toggle';
import { useCrmQuickAdd } from '@/components/layout/use-crm-quick-add';
import { MeetingApprovalsList, useMeetingApprovals } from '@/components/workday/MeetingInviteCenter';
import { handleApexNotificationNew } from '@/components/notifications/NotificationBell';

const NOTIFICATION_CATEGORY_VISUALS = {
  IMPORTANT_URGENT: { label: 'Action required', color: '#DC2626', icon: AlertCircle },
  IMPORTANT_NOT_URGENT: { label: 'Important update', color: '#EA580C', icon: Star },
  NOT_IMPORTANT_URGENT: { label: 'Time-sensitive', color: '#CA8A04', icon: Clock3 },
  NOT_IMPORTANT_NOT_URGENT: { label: 'General update', color: '#2563EB', icon: Info },
  CELEBRATION: { label: 'Celebration', color: '#7C3AED', icon: PartyPopper },
  SALES_CRM: { label: 'Sales CRM', color: '#C026D3', icon: Handshake },
} as const;

function notificationCategoryVisual(category: unknown) {
  const key = String(category ?? 'NOT_IMPORTANT_NOT_URGENT') as keyof typeof NOTIFICATION_CATEGORY_VISUALS;
  return NOTIFICATION_CATEGORY_VISUALS[key] ?? NOTIFICATION_CATEGORY_VISUALS.NOT_IMPORTANT_NOT_URGENT;
}

// Since 14 Dec 2026 /hrms and /sales-crm open inside the Apex screen too, so this is their top bar as well.
export function TopBar({ onOpenMenu, menuOpen = false }: { onOpenMenu?: () => void; menuOpen?: boolean } = {}) {
  const router = useRouter();
  const { user } = useAuthStore();
  const pathname = usePathname() ?? '';
  // Sales CRM pages (owner, 17 Dec 2026): search sits at the left, next to the logo.
  const onSalesCrm = pathname === '/sales-crm' || pathname.startsWith('/sales-crm/');
  const crmQuickAdd = useCrmQuickAdd(user?.id);
  const qc = useQueryClient();
  const [showNotifs,      setShowNotifs]      = useState(false);
  const [paletteOpen,     setPaletteOpen]     = useState(false);
  const [notifTab,        setNotifTab]        = useState<'notifications' | 'approvals'>('notifications');
  // Meetings to approve live in the bell (owner, 2026-11-26); the tab shows only when some are waiting.
  const { data: meetingApprovals = [] } = useMeetingApprovals();
  const approvalCount = meetingApprovals.length;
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

  const { data: unreadCount } = useQuery({
    queryKey: ['notifications-count'],
    queryFn: () => notificationsApi.getUnreadCount() as Promise<{ count: number }>,
    refetchInterval: pollWhileHealthy(15000),
  });

  const { data: notifRaw, isLoading: notifsLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationsApi.getAll() as Promise<any>,
    staleTime: 30000,
    refetchInterval: pollWhileHealthy(60000),
  });
  // Backend may return array directly OR { notifications: [...], total }
  const notifications: any[] = Array.isArray(notifRaw)
    ? notifRaw
    : (notifRaw as any)?.notifications ?? (notifRaw as any)?.data?.notifications ?? [];
  // Bell list (owner 4 Dec): every unread notification, plus only the 5 newest read ones so the
  // list stays short. Older read notifications stay saved; they are just not listed here.
  const READ_SHOWN = 5;
  const shownNotifications = (() => {
    let readLeft = READ_SHOWN;
    return notifications.filter((n: any) => !n.isRead || readLeft-- > 0);
  })();

  const markAllRead = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications-count'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  // Real-time socket: bump count + toast when a new notification arrives
  useSocket({
    // Shared handler: count, list, toast, announcements and Sales CRM access refresh.
    onNotificationNew: ({ notification }) => handleApexNotificationNew(qc, notification),

    onLeaveStatusChanged: ({ status }) => {
      const word = status === 'APPROVED' ? 'approved ✓' : 'rejected';
      toast(`Leave request ${word}`, {
        icon: status === 'APPROVED' ? '✅' : '❌',
        duration: 5000,
      });
    },
  });

  const count = (unreadCount as any)?.count ?? 0;

  const desktopSearchTrigger = (
    <button
      onClick={() => setPaletteOpen(true)}
      className="hidden sm:flex h-10 w-full max-w-[520px] items-center justify-between gap-2 rounded-[12px] px-3 text-[14px] transition-colors"
      style={{
        backgroundColor: 'var(--bg-tertiary)',
        color: 'var(--text-secondary)',
        border: '1px solid var(--border-primary)',
      }}
    >
      <span className="flex items-center gap-2">
        <Search size={16} />
        <span>Search…</span>
      </span>
      <kbd className="hidden xl:inline whitespace-nowrap rounded-md px-1.5 text-xs font-sans" style={{ border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>Ctrl K</kbd>
    </button>
  );

  return (
    <>
    <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    {crmQuickAdd.dialog}
    <header
      className="sticky top-0 z-30 flex h-16 flex-shrink-0 items-center gap-2 px-2.5 sm:gap-3 sm:px-6"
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
          className="md:hidden p-2 -ml-1 rounded-[12px] flex-shrink-0"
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
        className="flex flex-shrink-0 items-center gap-2.5 rounded-[12px] transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ outlineColor: 'var(--accent)' }}
        title="TechnoEdge Learning Services"
        aria-label="Go to dashboard"
      >
        <span className="apex-topbar-logo flex h-8 w-8 items-center justify-center overflow-hidden rounded-[12px] sm:h-10 sm:w-10">
          <Image src="/brand/technoedge-logo.png" alt="TechnoEdge" width={40} height={40} className="h-full w-full object-contain" priority />
        </span>
        <span className="apex-topbar-brand hidden min-w-0 max-w-[13rem] xl:block">
          <span className="block truncate text-[14px] font-bold" style={{ color: 'var(--text-primary)' }}>TechnoEdge Learning Services</span>
        </span>
      </Link>

      {/* The command bar keeps global search in the visual centre; on the Sales CRM pages it sits at the left. */}
      <div className={`flex min-w-0 flex-1 ${onSalesCrm ? 'justify-start' : 'justify-center'}`}>
        {desktopSearchTrigger}
      </div>

      {/* Right: immediate work actions. Personal account controls live in the sidebar. */}
      <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
        {/* Global search on phones (the labelled trigger below is hidden there) */}
        <button
          onClick={() => setPaletteOpen(true)}
          className="sm:hidden p-2 rounded-[12px]"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Search"
        >
          <Search size={16} />
        </button>
        {/* A Sales CRM page's own buttons go here (Leads: Import, Add LinkedIn Lead, Add Lead), before All departments. */}
        {onSalesCrm && <div id="apex-page-actions" className="apex-page-actions" />}
        {hasNightColours(pathname) && <DayNightToggle userId={user?.id} />}
        <DepartmentFilter />
        {user?.id && <QuickAccessTopbar userId={user.id} quickActions={crmQuickAdd.actions} />}

        {/* Notifications bell (Achievements tab removed for now) */}
        <div className="relative">
          <button
            onClick={() => { setShowNotifs(!showNotifs); setNotifTab('notifications'); }}
            aria-label="Notifications"
            className="relative grid h-10 w-10 place-items-center rounded-[12px] transition-colors"
            style={{ color: 'var(--accent)' }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <Bell size={20} />
            {count > 0 && (
              <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 bg-[#B91C1C] text-white text-[12px] leading-none font-bold rounded-full flex items-center justify-center">
                {count > 9 ? '9+' : count}
              </span>
            )}
          </button>

          {showNotifs && (
            <div
              className="absolute right-0 top-12 z-50 w-[400px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-[20px] shadow-xl"
              style={{
                backgroundColor: 'var(--surface-elevated)',
                border: '1px solid var(--border-primary)',
              }}
            >
              <div
                className="flex items-center justify-between gap-2 p-3"
                style={{ borderBottom: '1px solid var(--border-subtle)' }}
              >
                <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Notifications">
                  {(approvalCount > 0 ? ['notifications', 'approvals'] as const : ['notifications'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={notifTab === tab}
                      onClick={() => setNotifTab(tab)}
                      className="h-8 shrink-0 whitespace-nowrap rounded-full px-2.5 text-[13px] font-semibold transition-colors"
                      style={notifTab === tab
                        ? { backgroundColor: 'var(--accent)', color: '#FFFFFF' }
                        : { color: 'var(--text-secondary)' }}
                    >
                      {tab === 'notifications' ? 'Notifications' : `To approve · ${approvalCount}`}
                    </button>
                  ))}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {notifTab === 'notifications' && count > 0 && (
                    <button
                      onClick={() => markAllRead.mutate()}
                      disabled={markAllRead.isPending}
                      className="grid h-8 w-8 place-items-center rounded-full transition-colors hover:bg-[var(--bg-tertiary)] disabled:opacity-40"
                      style={{ color: 'var(--accent)' }}
                      title="Mark all as read"
                      aria-label="Mark all as read"
                    >
                      <CheckCheck size={16} />
                    </button>
                  )}
                  <button
                    onClick={() => setShowNotifs(false)}
                    className="grid h-8 w-8 place-items-center rounded-full transition-colors hover:bg-[var(--bg-tertiary)]"
                    style={{ color: 'var(--text-tertiary)' }}
                    title="Close notifications"
                    aria-label="Close notifications"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div
                className="max-h-[min(65vh,420px)] space-y-2 overflow-y-auto overscroll-contain p-2"
                style={{ scrollbarWidth: 'thin', scrollbarColor: 'var(--border-primary) transparent' }}
              >
                {notifTab === 'approvals' ? (
                  <MeetingApprovalsList onOpenTicket={(href) => { router.push(href); setShowNotifs(false); }} />
                ) : notifsLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-tertiary)' }} />
                  </div>
                ) : shownNotifications.length > 0 ? (
                  shownNotifications.map((n: any) => {
                    const categoryVisual = notificationCategoryVisual(n.category);
                    const CategoryIcon = categoryVisual.icon;
                    const href = n.entityType === 'TICKET' && n.entityId
                      ? `/tickets/${n.entityId}`
                      : n.entityType === 'PROJECT' && n.entityId
                      ? `/projects/${n.entityId}`
                      : n.entityType === 'LEAVE'
                      ? '/leave'
                      : n.entityType === 'Meeting' && n.entityId && /approval/i.test(n.title ?? '')
                      ? `/dashboard?meetingApproval=${encodeURIComponent(n.entityId)}`
                      : n.link || null;

                    const handleClick = () => {
                      if (!n.isRead) {
                        notificationsApi.markRead(n.id).then(() => {
                          qc.invalidateQueries({ queryKey: ['notifications-count'] });
                          qc.invalidateQueries({ queryKey: ['notifications'] });
                        });
                      }
                      if (href) { router.push(href); setShowNotifs(false); }
                    };

                    // Card look (canvas page 24, option C "4 shades lighter", owner 4 Dec): every card, read or
                    // unread, fades from a soft wash of the type's colour into the card colour, with a
                    // gradient icon tile and a faint glow. Only unread cards carry the coloured dot.
                    const c = categoryVisual.color;
                    const unread = !n.isRead;
                    const cardShadow = `0 4px 12px color-mix(in srgb, ${c} 5%, transparent)`;
                    const hoverShadow = `0 6px 16px color-mix(in srgb, ${c} 12%, transparent)`;
                    return (
                      <div
                        key={n.id}
                        onClick={handleClick}
                        className="flex gap-2.5 rounded-[16px] border px-3 py-2.5 transition-shadow"
                        style={{
                          borderColor: `color-mix(in srgb, ${c} 12%, var(--surface-card))`,
                          background: `linear-gradient(100deg, color-mix(in srgb, ${c} 7%, var(--surface-card)) 0%, color-mix(in srgb, ${c} 2.5%, var(--surface-card)) 55%, var(--surface-card) 100%)`,
                          boxShadow: cardShadow,
                          cursor: href ? 'pointer' : 'default',
                        }}
                        onMouseEnter={(e) => { if (href) e.currentTarget.style.boxShadow = hoverShadow; }}
                        onMouseLeave={(e) => { e.currentTarget.style.boxShadow = cardShadow; }}
                      >
                        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[12px]"
                          style={{ color: '#FFFFFF', background: `linear-gradient(135deg, color-mix(in srgb, ${c} 58%, #FFFFFF), color-mix(in srgb, ${c} 36%, #FFFFFF))` }}>
                          <CategoryIcon size={18} aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[12px] font-bold" style={{ color: `color-mix(in srgb, ${c} 75%, var(--text-primary))` }}>{categoryVisual.label}</p>
                            <span className="flex flex-shrink-0 items-center gap-1.5">
                              <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{formatRelativeTime(n.createdAt)}</span>
                              {unread && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c }} aria-label="Unread" />}
                            </span>
                          </div>
                          <p className="text-[14px] font-bold leading-5" style={{ color: 'var(--text-primary)' }}>{n.title}</p>
                          <p className="text-[12px] leading-4" style={{ color: 'var(--text-secondary)' }}>{n.message}</p>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="apex-empty" style={{ padding: '2rem 1rem' }}>
                    <div className="apex-empty-icon" style={{ width: '40px', height: '40px', fontSize: '20px' }}>✓</div>
                    <p className="apex-empty-title">You&apos;re all caught up</p>
                    <p className="apex-empty-desc">No new notifications</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

      </div>
    </header>
    </>
  );
}
