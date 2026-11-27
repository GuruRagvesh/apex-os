'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { notificationsApi } from '@/lib/api';
import { formatRelativeTime } from '@apex/shared-utilities';
import { pollWhileHealthy } from '@apex/shared-auth';
import { SALES_CRM_HOME, isSafeCrmTarget, useSalesCrmAccess } from '@apex/sales-crm-shared/api';
import { useAuthStore } from '@apex/core-identity';
import { MeetingApprovalsList, useMeetingApprovals } from '@/components/workday/MeetingInviteCenter';

/** Colours per variant. The Apex values are exactly what the inline bell always used; the CRM values are the shell's tokens. */
const PALETTE = {
  apex: {
    text: 'var(--text-primary)', textSecondary: 'var(--text-secondary)', textTertiary: 'var(--text-tertiary)',
    surface: 'var(--surface-elevated)', border: 'var(--border-primary)', borderSubtle: 'var(--border-subtle)',
    accent: 'var(--accent)', accentSubtle: 'var(--accent-subtle)', hover: 'var(--bg-tertiary)',
  },
  crm: {
    text: 'var(--color-text-primary)', textSecondary: 'var(--color-text-secondary)', textTertiary: 'var(--color-text-muted)',
    surface: 'var(--color-surface)', border: 'var(--color-border)', borderSubtle: 'var(--color-border)',
    accent: 'var(--color-primary)', accentSubtle: 'var(--color-primary-soft)', hover: 'var(--color-surface-hover)',
  },
} as const;

/**
 * The Apex notification bell, extracted from the TopBar without changing what it does or how it looks (WP-20 S4), and used
 * by the Sales CRM shell as `variant="crm"` (S6). It owns the two notification queries (unread count every 15 s, list every
 * 60 s, both backed off while the backend is unhealthy), mark-one-read, mark-all-read and the panel. The TopBar and the CRM
 * layout render it; the one socket each already opens feeds it through `handleApexNotificationNew`, and this component
 * never opens a socket of its own.
 *
 * Keyboard and assistive technology: the button announces the unread count and controls a non-modal dialog; rows are
 * operable with Enter and Space; Escape closes the panel and returns focus to the button; a press outside closes it.
 * Navigation: a Sales CRM row opens only a target `isSafeCrmTarget` accepts, otherwise the workspace home; every other
 * row routes exactly as before.
 */
export function NotificationBell({ variant = 'apex' }: { variant?: 'apex' | 'crm' } = {}) {
  const router = useRouter();
  const qc = useQueryClient();
  const [showNotifs, setShowNotifs] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const headingId = useId();
  const colors = PALETTE[variant];
  const crm = variant === 'crm';
  // Meetings to approve live in the bell (owner, 2026-11-26); the tab shows only when some are waiting.
  const [bellTab, setBellTab] = useState<'notifications' | 'approvals'>('notifications');
  const { data: meetingApprovals = [] } = useMeetingApprovals(!crm);
  const approvalCount = crm ? 0 : meetingApprovals.length;
  const tab = approvalCount > 0 ? bellTab : 'notifications';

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

  const markAllRead = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications-count'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  // Escape closes and returns focus to the bell; a press outside closes (focus stays where the person clicked).
  useEffect(() => {
    if (!showNotifs) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setShowNotifs(false);
      buttonRef.current?.focus();
    };
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setShowNotifs(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [showNotifs]);

  const count = (unreadCount as any)?.count ?? 0;
  const closeAndFocus = () => { setShowNotifs(false); buttonRef.current?.focus(); };

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setShowNotifs(!showNotifs)}
        className={crm ? undefined : 'relative p-2 rounded-xl transition-colors'}
        style={crm
          ? { position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 'var(--control-size, 36px)', height: 'var(--control-size, 36px)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-secondary)', cursor: 'pointer' }
          : { color: 'var(--text-secondary)' }}
        onMouseEnter={crm ? undefined : (e) => (e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)')}
        onMouseLeave={crm ? undefined : (e) => (e.currentTarget.style.backgroundColor = 'transparent')}
        aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}
        aria-haspopup="dialog"
        aria-expanded={showNotifs}
        aria-controls={panelId}
      >
        <Bell size={18} />
        {count > 0 && (
          <span aria-hidden="true" className="absolute top-1 right-1 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      {showNotifs && (
        <div
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={headingId}
          className="absolute right-0 top-10 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl shadow-lg z-50"
          style={{
            backgroundColor: colors.surface,
            border: `1px solid ${colors.border}`,
          }}
        >
          <div
            className="p-3 flex items-center justify-between"
            style={{ borderBottom: `1px solid ${colors.borderSubtle}` }}
          >
            <h3 id={headingId} className="font-semibold text-sm" style={{ color: colors.text }}>Notifications</h3>
            <div className="flex items-center gap-2">
              {count > 0 && (
                <button
                  type="button"
                  onClick={() => markAllRead.mutate()}
                  disabled={markAllRead.isPending}
                  className="flex items-center gap-1 text-xs disabled:opacity-40 hover:underline"
                  style={crm ? { color: colors.accent, minHeight: 'var(--control-size, 36px)', minWidth: 'var(--control-size, 36px)', justifyContent: 'center' } : { color: colors.accent }}
                  title="Mark all as read"
                >
                  <CheckCheck size={13} />
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={closeAndFocus}
                className="text-xs hover:opacity-70"
                style={crm ? { color: colors.textTertiary, minHeight: 'var(--control-size, 36px)', minWidth: 'var(--control-size, 36px)' } : { color: colors.textTertiary }}
              >
                Close
              </button>
            </div>
          </div>
          {approvalCount > 0 && (
            <div role="tablist" aria-label="Bell" className="flex gap-1 px-3 pt-2" style={{ borderBottom: `1px solid ${colors.borderSubtle}` }}>
              {(['notifications', 'approvals'] as const).map((t) => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setBellTab(t)}
                  className="-mb-px border-b-2 px-2 pb-2 text-xs font-semibold"
                  style={{ borderColor: tab === t ? colors.accent : 'transparent', color: tab === t ? colors.accent : colors.textSecondary }}>
                  {t === 'notifications' ? 'Notifications' : `To approve · ${approvalCount}`}
                </button>
              ))}
            </div>
          )}
          <div className="max-h-72 overflow-y-auto">
            {tab === 'approvals' ? (
              <MeetingApprovalsList onOpenTicket={(href) => { router.push(href); setShowNotifs(false); }} />
            ) : notifsLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 size={18} className="animate-spin" style={{ color: colors.textTertiary }} />
              </div>
            ) : notifications.length > 0 ? (
              notifications.map((n: any) => {
                const href = n.entityType === 'sales_crm'
                  // A Sales CRM row opens only a catalogue target, otherwise the workspace home; the page does its own authorized read.
                  ? (isSafeCrmTarget(n.link) ? n.link : SALES_CRM_HOME)
                  : n.entityType === 'TICKET' && n.entityId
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

                return (
                  <div
                    key={n.id}
                    role="button"
                    tabIndex={0}
                    onClick={handleClick}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleClick(); }
                    }}
                    className="flex gap-2.5 transition-colors"
                    style={{
                      ...(crm ? { minHeight: 'var(--control-size, 36px)' } : {}),
                      padding: '0.75rem',
                      borderBottom: `1px solid ${colors.borderSubtle}`,
                      backgroundColor: !n.isRead ? colors.accentSubtle : 'transparent',
                      cursor: href ? 'pointer' : 'default',
                    }}
                    onMouseEnter={(e) => { if (href) e.currentTarget.style.backgroundColor = colors.hover; }}
                    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = !n.isRead ? colors.accentSubtle : 'transparent'; }}
                  >
                    {!n.isRead && (
                      <span className="mt-1.5 flex-shrink-0 w-2 h-2 rounded-full" style={{ backgroundColor: colors.accent }} />
                    )}
                    <div className={!n.isRead ? 'flex-1' : 'pl-4 flex-1'}>
                      <p className="text-sm font-medium" style={{ color: colors.text }}>{n.title}</p>
                      <p className="text-xs mt-0.5" style={{ color: colors.textSecondary }}>{n.message}</p>
                      <p className="text-xs mt-1" style={{ color: colors.textTertiary }}>{formatRelativeTime(n.createdAt)}</p>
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
  );
}

/**
 * What the TopBar's socket does when a `notification:new` event arrives: bump the count, prepend to the list, toast, and
 * the two side effects for access changes and announcements. Moved here unchanged from the TopBar (WP-20 S4); it is the
 * handler the bell's data depends on, so it lives next to the bell. Sales CRM rows never travel on this event.
 */
export function handleApexNotificationNew(qc: QueryClient, notification: any) {
  qc.setQueryData(['notifications-count'], (old: any) => ({
    count: (old?.count ?? 0) + 1,
  }));
  // Prepend to the open panel list if it's visible
  qc.setQueryData(['notifications'], (old: any) =>
    Array.isArray(old) ? [{ ...notification, isRead: false }, ...old] : old,
  );
  toast(notification.title ?? 'New notification', {
    icon: '🔔',
    duration: 4000,
    style: { fontSize: '13px' },
  });
  if (notification.entityType === 'SalesCrmAccess') {
    // Access changed: re-read the backend entitlement so the workspace
    // menu matches it right away.
    void useSalesCrmAccess.getState().refresh(useAuthStore.getState().user?.id);
  }
  if (notification.entityType === 'announcement') {
    // Reuse the one existing app socket instead of polling a second live
    // channel. The lightweight feed opens the full-screen notice, while
    // the dashboard ticker refreshes from the same event.
    void qc.invalidateQueries({ queryKey: ['current-announcements'] });
    void qc.invalidateQueries({ queryKey: ['home-carousel'] });
  }
}
