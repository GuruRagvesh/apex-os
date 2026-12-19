'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { AlarmClock, BriefcaseBusiness, Copy, Link as LinkIcon, Plus, TicketPlus, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useTicketCreationGate } from '@apex/operations-tickets-lifecycle/components/ticket-creation-gate';
import { ModalPortal } from '../components/ModalPortal';
import { QuickAddIcon } from '../components/QuickAddIcon';
import { dashboardApi } from '../api';
import { WorkspaceSection, type WorkspaceQuickAction } from './WorkspaceSection';
import type { HomeWorkspace } from './home-types';
import { QuickWheel, type WheelSlotView, type WheelSub } from './quick-wheel/QuickWheel';
import { PrioritiesPopup, RemindersPopup, reminderClock } from './quick-wheel/QuickPopups';
import { WheelCustomise } from './quick-wheel/WheelCustomise';
import { useReminderAlerts, useReminders } from './quick-wheel/reminders-store';
import { isOwnSlot, wheelAction, WHEEL_ICONS, useWheelSlots } from './quick-wheel/wheel-slots';

type DrawerSection = 'essentials' | 'notes' | 'all';
type Popup = 'todo' | 'reminders' | 'customise';

const firstWord = (text: string, max = 10) => { const w = text.trim().split(/\s+/)[0] ?? ''; return w.length > max ? `${w.slice(0, max - 1)}…` : w; };

/**
 * Quick access: an icon in the top bar (any page). It opens the quick access
 * wheel (canvas page 41, owner 19 Dec 2026). Daily essentials and Notes open the
 * personal workspace drawer at that part; Daily priorities, Reminders and
 * Customise open their own pop-ups.
 * `quickActions`: extra drawer tiles the app layer adds before Create Ticket (New Lead and New Activity for Sales CRM people).
 */
export function QuickAccessTopbar({ userId, quickActions = [] }: { userId: string; quickActions?: WorkspaceQuickAction[] }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [wheel, setWheel] = useState(false);
  const [drawer, setDrawer] = useState<DrawerSection | null>(null);
  const [popup, setPopup] = useState<Popup | null>(null);
  // Moving to another page (e.g. "Show more" → Profile › Notes) closes the drawer and the wheel.
  const pathname = usePathname();
  useEffect(() => { setDrawer(null); setWheel(false); }, [pathname]);

  useEffect(() => {
    if (!drawer) return;
    // Escape belongs to the ticket pop-up while it is open over the notes.
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.body.hasAttribute('data-note-tickets-open')) setDrawer(null); };
    document.addEventListener('keydown', onKeyDown);
    // open at the part that was picked on the wheel
    const timer = drawer === 'all' ? 0 : window.setTimeout(() => {
      document.querySelector(`.apex-workspace-drawer [data-quick-section="${drawer}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 150);
    return () => { document.removeEventListener('keydown', onKeyDown); window.clearTimeout(timer); };
  }, [drawer]);

  const prefetchWorkspace = useCallback(() => queryClient.prefetchQuery({
    queryKey: ['home-workspace', userId],
    queryFn: () => dashboardApi.getHomeWorkspace() as Promise<HomeWorkspace>,
    staleTime: 5 * 60_000,
  }), [queryClient, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void prefetchWorkspace(); }, 1_200);
    return () => window.clearTimeout(timer);
  }, [prefetchWorkspace]);

  // Reminders that come due on any page.
  useReminderAlerts(userId);

  // ── the wheel's live lines and inner shortcuts ──
  const { slots } = useWheelSlots(userId);
  const { data: workspace } = useQuery({
    queryKey: ['home-workspace', userId],
    queryFn: () => dashboardApi.getHomeWorkspace() as Promise<HomeWorkspace>,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    enabled: wheel,
  });
  const reminders = useReminders(userId);
  const ticketGate = useTicketCreationGate({ enabled: wheel });

  const go = useCallback((href: string) => {
    setWheel(false);
    if (/^https:\/\//.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
    else router.push(href);
  }, [router]);
  const newTicket = useCallback(() => {
    if (!ticketGate.allowed) { toast.error(ticketGate.reason ?? 'Ticket creation is unavailable'); return; }
    go('/tickets/new');
  }, [ticketGate.allowed, ticketGate.reason, go]);
  const openDrawer = useCallback((section: DrawerSection) => { setWheel(false); void prefetchWorkspace(); setDrawer(section); }, [prefetchWorkspace]);
  const openPopup = useCallback((p: Popup) => { setWheel(false); setPopup(p); }, []);

  const { views, subs } = useMemo(() => {
    const essentials = (workspace?.essentials ?? []).filter((l) => l.url).slice(0, 4);
    const notes = (workspace?.notes ?? []).filter((n) => n.updatedAt ?? n.createdAt);
    const tasks = workspace?.checklist ?? [];
    const upcoming = reminders.filter((r) => !r.shownAt);
    const live: Record<string, { status?: string; subs?: WheelSub[] }> = {
      links: {
        status: workspace ? (essentials.length ? `${essentials.length} main link${essentials.length === 1 ? '' : 's'}` : 'None yet') : undefined,
        subs: essentials.length
          ? essentials.map((l) => ({ id: l.id, label: firstWord(l.label), icon: <LinkIcon aria-hidden />, run: () => go(l.url) }))
          : [{ id: 'add', label: 'Add links', icon: <Plus aria-hidden />, run: () => openDrawer('essentials') }],
      },
      notes: { status: workspace ? (notes.length ? `${notes.length} saved` : 'None yet') : undefined },
      todo: { status: workspace ? (tasks.length ? `${tasks.filter((t) => t.done).length}/${tasks.length} done` : 'Nothing yet') : undefined },
      reminders: {
        status: upcoming[0] ? `Next ${reminderClock(upcoming[0].at)}` : 'None set',
        subs: upcoming.length
          ? upcoming.slice(0, 3).map((r) => ({ id: r.id, label: firstWord(r.text, 11), icon: <AlarmClock aria-hidden />, run: () => openPopup('reminders') }))
          : [{ id: 'new', label: 'New', icon: <Plus aria-hidden />, run: () => openPopup('reminders') }],
      },
      tickets: {
        subs: [
          { id: 'new', label: 'New ticket', icon: <TicketPlus aria-hidden />, run: newTicket },
          // your default tickets are the quick chips on the New ticket page
          { id: 'default', label: 'Default', icon: <Copy aria-hidden />, run: newTicket },
        ],
      },
    };
    const views: (WheelSlotView | null)[] = slots.map((s) => {
      if (!s) return null;
      if (isOwnSlot(s)) return { label: s.label, icon: WHEEL_ICONS[s.icon] ?? WHEEL_ICONS.link, description: s.href };
      const a = wheelAction(s);
      return a ? { label: a.label, icon: WHEEL_ICONS[a.icon], status: live[a.id]?.status, description: a.description } : null;
    });
    const subs = slots.map((s) => (typeof s === 'string' ? live[s]?.subs ?? [] : []));
    return { views, subs };
  }, [slots, workspace, reminders, go, openDrawer, openPopup, newTicket]);

  const choose = (i: number) => {
    const s = slots[i];
    if (!s) { openPopup('customise'); return; }
    if (isOwnSlot(s)) { go(s.href); return; }
    switch (s) {
      case 'links': openDrawer('essentials'); break;
      case 'notes': openDrawer('notes'); break;
      case 'todo': openPopup('todo'); break;
      case 'reminders': openPopup('reminders'); break;
      case 'tickets': case 'new-ticket': newTicket(); break;
      case 'apply-leave': go('/leave?apply=true'); break;
      case 'leave': go('/leave'); break;
      case 'attendance': go('/attendance'); break;
      case 'kanban': go('/kanban'); break;
      case 'projects': go('/projects'); break;
    }
  };

  return <>
    <button
      type="button"
      onPointerEnter={() => { void prefetchWorkspace(); }}
      onFocus={() => { void prefetchWorkspace(); }}
      onClick={() => { void prefetchWorkspace(); setWheel(true); }}
      className="grid h-10 w-10 place-items-center rounded-[12px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-tertiary)]"
      aria-label="Quick access"
      title="Quick access"
      aria-haspopup="dialog"
      aria-expanded={wheel || drawer !== null}
    >
      <QuickAddIcon />
    </button>

    {wheel && <QuickWheel slots={views} subs={subs} onChoose={choose} onCustomise={() => openPopup('customise')} onClose={() => setWheel(false)} />}
    {popup === 'todo' && <PrioritiesPopup userId={userId} onClose={() => setPopup(null)} />}
    {popup === 'reminders' && <RemindersPopup userId={userId} onClose={() => setPopup(null)} />}
    {popup === 'customise' && <WheelCustomise userId={userId} onClose={() => setPopup(null)} onOpenWheel={() => { setPopup(null); setWheel(true); }} />}

    {drawer && <ModalPortal>
      <div className="apex-workspace-drawer-layer" role="presentation">
        <button type="button" className="apex-workspace-drawer-scrim" aria-label="Close quick access" onClick={() => setDrawer(null)} />
        <aside className="apex-workspace-drawer" role="dialog" aria-modal="true" aria-label="Quick access workspace">
          <header className="apex-workspace-drawer-header">
            <div className="flex min-w-0 items-center gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--apex-brand-soft,#dbeafe)] text-[var(--apex-brand,#1d4ed8)]"><BriefcaseBusiness size={18} /></span><div><p className="text-sm font-semibold text-[var(--apex-ink,#0f172a)]">Quick access</p><p className="mt-0.5 text-xs text-slate-500">Your personal workspace</p></div></div>
            <button type="button" onClick={() => setDrawer(null)} className="apex-workspace-drawer-close" aria-label="Close quick access"><X size={18} /></button>
          </header>
          <div className="apex-workspace-drawer-content"><WorkspaceSection userId={userId} drawer quickActions={quickActions.map((action) => ({ ...action, onSelect: () => { setDrawer(null); action.onSelect(); } }))} /></div>
        </aside>
      </div>
    </ModalPortal>}
  </>;
}
