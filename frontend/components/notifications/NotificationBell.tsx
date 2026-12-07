'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { notificationsApi, workdayApi } from '@/lib/api';
import { formatRelativeTime } from '@apex/shared-utilities';
import { pollWhileHealthy } from '@apex/shared-auth';
import { SALES_CRM_HOME, isSafeCrmTarget, useSalesCrmAccess } from '@apex/sales-crm-shared/api';
import { useAuthStore } from '@apex/core-identity';
import { MeetingApprovalsList, useMeetingApprovals } from '@/components/workday/MeetingInviteCenter';
import { readWorkStatus } from '@/components/workday/work-status';
import styles from './notification-bell.module.css';

/** Bell colour per work status; every other status uses the theme's own text colour. Working is the app-wide work green. */
const STATUS_COLOR = { working: 'var(--apex-success)', break: '#FF6A13', meeting: '#2563EB' } as const;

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
 * The Apex notification bell, extracted from the TopBar (WP-20 S4), and used
 * by the Sales CRM shell as `variant="crm"` (S6). It owns the two notification queries (unread count every 15 s, list every
 * 60 s, both backed off while the backend is unhealthy), mark-one-read, mark-all-read and the panel. The TopBar and the CRM
 * layout render it; the one socket each already opens feeds it through `handleApexNotificationNew`, and this component
 * never opens a socket of its own.
 *
 * The bell's colour is the person's work status, read from the shared ['workday-today'] query, and it rings for as long as
 * the server's unread count is above zero. Opening the panel marks nothing read.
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

  // The same query the workday controls use, so a status change there recolours the bell at once.
  const userId = useAuthStore((state) => state.user?.id);
  const { data: workdayData } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    refetchInterval: pollWhileHealthy(60000),
    staleTime: 30000,
    enabled: !!userId,
  });
  const workStatus = readWorkStatus(workdayData);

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
    // Success or failure, the server's count decides whether the bell keeps ringing.
    onSettled: () => {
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
  const bellColor = workStatus.kind === 'neutral' ? colors.text : STATUS_COLOR[workStatus.kind];
  const buttonLabel = (count > 0 ? `Notifications, ${count} unread` : 'Notifications') + (workStatus.label ? `. Status: ${workStatus.label}.` : '');
  const closeAndFocus = () => { setShowNotifs(false); buttonRef.current?.focus(); };

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setShowNotifs(!showNotifs)}
        className={crm ? undefined : 'relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors'}
        style={crm
          ? { position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, width: 'var(--control-size, 36px)', height: 'var(--control-size, 36px)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: bellColor, cursor: 'pointer' }
          : { color: bellColor }}
        onMouseEnter={crm ? undefined : (e) => (e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)')}
        onMouseLeave={crm ? undefined : (e) => (e.currentTarget.style.backgroundColor = 'transparent')}
        aria-label={buttonLabel}
        title={workStatus.label ? `Status: ${workStatus.label}` : undefined}
        aria-haspopup="dialog"
        aria-expanded={showNotifs}
        aria-controls={panelId}
      >
        <span aria-hidden="true" data-ringing={count > 0} className={`${styles.glyph} ${count > 0 ? styles.ringing : ''}`}>
          <span className={styles.bell}><Bell size={24} fill={workStatus.kind === 'neutral' ? 'none' : 'currentColor'} /></span>
          {count > 0 && (
            <svg className={styles.arcs} viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M5.2 16a8 8 0 0 0 0 6M2.6 14.5a12 12 0 0 0 0 9M30.8 16a8 8 0 0 1 0 6M33.4 14.5a12 12 0 0 1 0 9" />
            </svg>
          )}
          {count > 0 && <span className={styles.badge}>{count > 9 ? '9+' : count}</span>}
        </span>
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
                    notificationsApi.markRead(n.id).catch(() => undefined).then(() => {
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
