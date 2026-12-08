'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { useAuthStore } from '@apex/core-identity';
import { SALES_CRM_FORBIDDEN_EVENT } from '@apex/shared-auth';
import { Clock, Lock, ShieldAlert } from 'lucide-react';
import { SalesCrmShell, canOpenRoute, firstOpenRoute, getPaletteSnapshot, getServerPaletteSnapshot, isRouteLive, routeForPath, seesUnmigratedPreview, subscribeToPalette, useSalesCrmSessionGuard } from '@apex/sales-crm-shell';
import { SALES_CRM_WORKSPACE_CODES, createSalesCrmRealtime, describeNoAccess, useSalesCrmAccess, type SalesCrmRealtime } from '@apex/sales-crm-shared/api';
import { useSocket } from '@/hooks/useSocket';
import { NotificationBell } from '@/components/notifications/NotificationBell';

/**
 * The access-check and no-access screens render before the CRM shell (and its tokens) exist, so they carry their own colours: Night Blue
 * (navy) by default, and TechnoEdge Green's light values while Apex has html[data-palette="green"].
 */
const GATE_COLORS = {
  default: { page: '#0A1228', card: '#141F42', edge: '#1B2F6E', title: '#FFFFFF', body: '#D8DEEE', icon: '#A9C1F8', iconBg: 'rgba(127,163,240,0.16)', spinner: '#7FA3F0', primary: '#2447B8', secondaryText: '#FFFFFF', secondaryEdge: 'rgba(255,255,255,0.30)' },
  green: { page: '#F8FCFA', card: '#FFFFFF', edge: '#E4EAE6', title: '#0C0F0E', body: '#565E5A', icon: '#0B7A58', iconBg: 'rgba(11,122,88,.08)', spinner: '#0B7A58', primary: '#0B7A58', secondaryText: '#0B7A58', secondaryEdge: '#0B7A58' },
} as const;
type GateColors = (typeof GATE_COLORS)[keyof typeof GATE_COLORS];

// Shared shell + access gate for the whole /sales-crm route tree (Phase 0E).
//
// The decision comes from the backend's central evaluator (/auth/me →
// salesCrm), re-read every time the workspace opens. Nothing protected
// renders until that answer is in, and the cached Apex user's role is never
// used to decide CRM access. Every CRM API call is authorized again on the
// server; this gate only keeps the screens honest.
//
// Mid-session revocation: the next CRM API call is refused with a
// SALES_CRM_* code; the authenticated client announces it, this layout
// re-reads the entitlement once, and if workspace access is gone it returns
// the person to Apex Home with a notice. The Apex session is kept.
//
// Realtime (WP-20 S5): this layout owns the workspace's ONE socket. A `sales-crm:changed` hint refetches the screens on
// show through their normal authorized reads; `sales-crm:access-changed` re-reads the entitlement and ends the visit when
// access is gone; a reconnect recovers missed events at most every 30 s. The session guard purges every cached CRM query
// when the account changes or the person leaves. Nothing is ever rendered from a socket payload.
export default function SalesCrmLayout({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, hasHydrated } = useAuthStore();
  const router = useRouter();
  const pathname = usePathname() ?? '/sales-crm';
  const { entitlement, state, userId, refresh } = useSalesCrmAccess();
  const hadAccess = useRef(false);
  const lastForbiddenRefresh = useRef(0);
  const queryClient = useQueryClient();
  const palette = useSyncExternalStore(subscribeToPalette, getPaletteSnapshot, getServerPaletteSnapshot);
  const gate: GateColors = GATE_COLORS[palette];
  const { leaveWorkspace } = useSalesCrmSessionGuard({
    notify: (message) => toast(message, { icon: '🔒', duration: 6000, id: 'sales-crm-access-ended' }),
  });

  // One realtime controller per signed-in account; it is dropped (pending work and duplicate memory included) when the
  // account changes, so an event meant for the previous account can never act on the next one.
  const realtimeRef = useRef<SalesCrmRealtime | null>(null);
  const realtimeUserId = hasHydrated && isAuthenticated ? user?.id ?? null : null;
  useEffect(() => {
    if (!realtimeUserId) return;
    const controller = createSalesCrmRealtime({
      queryClient,
      userId: realtimeUserId,
      getAuthUserId: () => useAuthStore.getState().user?.id,
      getAccess: () => useSalesCrmAccess.getState(),
      refreshAccess: (id) => useSalesCrmAccess.getState().refresh(id),
      notify: () => toast('New Sales CRM notification', { id: 'sales-crm-new-notification' }),
    });
    realtimeRef.current = controller;
    return () => {
      controller.dispose();
      if (realtimeRef.current === controller) realtimeRef.current = null;
    };
  }, [realtimeUserId, queryClient]);

  // The workspace's single socket (the Apex TopBar is not mounted under /sales-crm).
  useSocket({
    onSalesCrmChanged: (envelope) => realtimeRef.current?.applySalesCrmRealtime(envelope),
    onSalesCrmAccessChanged: () => {
      const id = useAuthStore.getState().user?.id;
      if (!id) return;
      void (async () => {
        const fresh = await useSalesCrmAccess.getState().refresh(id);
        if (useAuthStore.getState().user?.id !== id) return; // the account changed while the answer was on its way
        if (useSalesCrmAccess.getState().state !== 'ready') return; // check failed: stay; the server keeps refusing
        if (!fresh?.hasWorkspaceAccess) leaveWorkspace(describeNoAccess(fresh).title + '. You are back on Apex OS Home.');
        else void queryClient.invalidateQueries({ queryKey: ['sales-crm'], refetchType: 'active' }); // permissions may have changed: re-authorized reads
      })();
    },
    onSocketReconnected: () => { realtimeRef.current?.recoverAfterReconnect(); },
  });

  useEffect(() => {
    if (hasHydrated && !isAuthenticated) router.replace('/login');
  }, [hasHydrated, isAuthenticated, router]);

  // Opening the workspace always asks the backend again.
  useEffect(() => {
    if (hasHydrated && isAuthenticated && user?.id) void refresh(user.id);
  }, [hasHydrated, isAuthenticated, user?.id, refresh]);

  // Moving to another CRM page re-checks, so a change made elsewhere shows up.
  // (No window focus/visibility listeners: the frontend keeps none by rule.)
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (!user?.id || lastPath.current === pathname) return;
    lastPath.current = pathname;
    void refresh(user.id);
  }, [pathname, user?.id, refresh]);

  // A CRM request refused by the backend: re-read once (throttled, so a burst
  // of failing requests cannot loop) and let the new answer decide.
  useEffect(() => {
    if (!user?.id) return;
    const onForbidden = async (event: Event) => {
      const now = Date.now();
      if (now - lastForbiddenRefresh.current < 3000) return;
      lastForbiddenRefresh.current = now;
      const code = (event as CustomEvent<{ code?: string }>).detail?.code ?? '';
      const fresh = await refresh(user.id);
      if (useSalesCrmAccess.getState().state !== 'ready') return; // check failed: stay, fail closed on the server
      if (!fresh?.hasWorkspaceAccess) {
        leaveWorkspace(describeNoAccess(fresh).title + '. You are back on Apex OS Home.');
      } else if (!SALES_CRM_WORKSPACE_CODES.includes(code)) {
        toast('Your Sales CRM permissions changed. The menu has been updated.', { id: 'sales-crm-permissions-changed' });
      }
    };
    window.addEventListener(SALES_CRM_FORBIDDEN_EVENT, onForbidden);
    return () => window.removeEventListener(SALES_CRM_FORBIDDEN_EVENT, onForbidden);
  }, [user?.id, refresh, leaveWorkspace]);

  const ready = hasHydrated && isAuthenticated && !!user?.id && userId === user.id && (state === 'ready' || state === 'error');
  const hasAccess = ready && entitlement?.hasWorkspaceAccess === true;

  // Access ended while the workspace was open (page-change re-check, notification).
  useEffect(() => {
    if (!ready) return;
    if (hasAccess) { hadAccess.current = true; return; }
    // Only a definite "no" from the backend ends the visit; a failed check does not.
    if (hadAccess.current && state === 'ready') leaveWorkspace(describeNoAccess(entitlement).title + '. You are back on Apex OS Home.');
  }, [ready, hasAccess, state, entitlement, leaveWorkspace]);

  // The bare /sales-crm landing goes to the first live page this person can
  // open (Leads for most), instead of a pending-migration notice.
  const landingHref = hasAccess && !seesUnmigratedPreview(entitlement) ? firstOpenRoute(entitlement)?.href ?? null : null;
  useEffect(() => {
    if ((pathname === '/sales-crm' || pathname === '/sales-crm/') && landingHref && landingHref !== '/sales-crm/dashboard') router.replace(landingHref);
  }, [pathname, landingHref, router]);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: gate.page }} role="status" aria-live="polite">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2" style={{ borderColor: gate.spinner }} />
        <span className="sr-only">Checking your Sales CRM access…</span>
      </div>
    );
  }

  if (!hasAccess) {
    const copy = state === 'error'
      ? { title: 'Sales CRM access could not be checked', body: 'Apex OS could not confirm your Sales CRM access right now. Please try again in a moment.' }
      : describeNoAccess(entitlement);
    return (
      <GateCard
        colors={gate}
        icon={entitlement?.status === 'SCHEDULED' ? <Clock size={24} style={{ color: gate.icon }} /> : <ShieldAlert size={24} style={{ color: gate.icon }} />}
        title={copy.title}
        body={copy.body}
        action={state === 'error' ? { label: 'Try again', onClick: () => void refresh(user!.id) } : undefined}
      />
    );
  }

  const route = routeForPath(pathname);
  const allowed = route ? canOpenRoute(route, entitlement) : true;
  const preview = seesUnmigratedPreview(entitlement);
  const workspaceOnly = (entitlement?.actions ?? []).filter((a) => a !== 'crm.workspace.open').length === 0;
  const landing = firstOpenRoute(entitlement);

  let content: React.ReactNode = children;
  if (workspaceOnly) {
    content = (
      <InlineNotice
        title="No Sales CRM functions yet"
        body="You can open the Sales CRM workspace, but no functions (such as Sales or Pre-Sales) have been assigned to you yet. Ask your manager or an administrator."
      />
    );
  } else if (route && !allowed) {
    content = (
      <InlineNotice
        title="This page is not part of your Sales CRM functions"
        body="Your access does not include this page."
        link={landing ? { href: landing.href, label: `Go to ${landing.label}` } : undefined}
      />
    );
  } else if (route && !isRouteLive(route) && !preview) {
    content = (
      <InlineNotice
        title={`${route.label} is pending migration`}
        body="This part of Sales CRM has not moved to Apex OS yet, so it has no live data. Leads, Clients, Trainers and Database are available now."
        link={landing && landing.href !== route.href ? { href: landing.href, label: `Go to ${landing.label}` } : undefined}
      />
    );
  } else if (route && !isRouteLive(route) && preview) {
    content = (
      <>
        <div role="note" className="mx-4 mt-4 rounded-lg px-4 py-2 text-xs" style={{ background: 'var(--nb-brand-soft)', color: 'var(--color-text-primary)', border: '1px solid var(--nb-brand-soft-line)' }}>
          Admin preview: this page still shows the standalone CRM&apos;s local sample data and has not migrated to Apex OS. Do not treat it as live records.
        </div>
        {children}
      </>
    );
  }

  // The shared Apex bell is injected here (platforms may not import frontend/). It is the only bell in the workspace and opens
  // no socket: the one socket above feeds it through the realtime helper's bell-query refresh.
  return <SalesCrmShell entitlement={entitlement} notificationBell={<NotificationBell variant="crm" />}>{content}</SalesCrmShell>;
}

function GateCard({ colors, icon, title, body, action }: { colors: GateColors; icon: React.ReactNode; title: string; body: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-6" style={{ backgroundColor: colors.page }}>
      <div role="alert" className="max-w-xl w-full rounded-2xl p-8 text-center space-y-4" style={{ backgroundColor: colors.card, border: `1px solid ${colors.edge}` }}>
        <div className="mx-auto w-12 h-12 rounded-full flex items-center justify-center" style={{ backgroundColor: colors.iconBg }}>
          {icon}
        </div>
        <div>
          <h1 className="text-lg font-semibold" style={{ color: colors.title }}>{title}</h1>
          <p className="text-sm mt-2" style={{ color: colors.body }}>{body}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          {action && (
            <button type="button" onClick={action.onClick} className="px-4 py-2 rounded-lg text-sm font-semibold" style={{ color: colors.secondaryText, border: `1px solid ${colors.secondaryEdge}` }}>
              {action.label}
            </button>
          )}
          <Link href="/dashboard" className="inline-flex justify-center px-4 py-2 rounded-lg text-sm font-semibold text-white transition-colors" style={{ backgroundColor: colors.primary }}>
            Back to Apex OS Home
          </Link>
        </div>
      </div>
    </div>
  );
}

function InlineNotice({ title, body, link }: { title: string; body: string; link?: { href: string; label: string } }) {
  return (
    <div className="p-6">
      <div role="status" className="max-w-2xl rounded-2xl border p-6 space-y-3" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
        <div className="flex items-center gap-3">
          <Lock size={18} style={{ color: 'var(--color-text-secondary)' }} />
          <h2 className="text-base font-semibold" style={{ color: 'var(--color-text-primary)' }}>{title}</h2>
        </div>
        <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>{body}</p>
        {link && (
          <Link href={link.href} className="inline-flex text-sm font-semibold underline" style={{ color: 'var(--color-primary)' }}>
            {link.label}
          </Link>
        )}
      </div>
    </div>
  );
}
