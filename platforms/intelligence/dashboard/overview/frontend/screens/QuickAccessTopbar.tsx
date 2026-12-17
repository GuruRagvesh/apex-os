'use client';

import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { BriefcaseBusiness, X } from 'lucide-react';
import { ModalPortal } from '../components/ModalPortal';
import { QuickAddIcon } from '../components/QuickAddIcon';
import { dashboardApi } from '../api';
import { WorkspaceSection, type WorkspaceQuickAction } from './WorkspaceSection';
import type { HomeWorkspace } from './home-types';

/**
 * Quick access: an icon in the top bar that opens the personal workspace drawer (any page).
 * `quickActions`: extra tiles the app layer adds before Create Ticket (New Lead and New Activity for Sales CRM people).
 */
export function QuickAccessTopbar({ userId, quickActions = [] }: { userId: string; quickActions?: WorkspaceQuickAction[] }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  // Moving to another page (e.g. "Show more" → Profile › Notes) closes the drawer.
  const pathname = usePathname();
  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    if (!open) return;
    // Escape belongs to the ticket pop-up while it is open over the notes.
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.body.hasAttribute('data-note-tickets-open')) setOpen(false); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const prefetchWorkspace = useCallback(() => queryClient.prefetchQuery({
    queryKey: ['home-workspace', userId],
    queryFn: () => dashboardApi.getHomeWorkspace() as Promise<HomeWorkspace>,
    staleTime: 5 * 60_000,
  }), [queryClient, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void prefetchWorkspace(); }, 1_200);
    return () => window.clearTimeout(timer);
  }, [prefetchWorkspace]);

  return <>
    <button
      type="button"
      onPointerEnter={() => { void prefetchWorkspace(); }}
      onFocus={() => { void prefetchWorkspace(); }}
      onClick={() => { void prefetchWorkspace(); setOpen(true); }}
      className="grid h-10 w-10 place-items-center rounded-[12px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-tertiary)]"
      aria-label="Quick access"
      title="Quick access"
      aria-haspopup="dialog"
      aria-expanded={open}
    >
      <QuickAddIcon />
    </button>

    {open && <ModalPortal>
      <div className="apex-workspace-drawer-layer" role="presentation">
        <button type="button" className="apex-workspace-drawer-scrim" aria-label="Close quick access" onClick={() => setOpen(false)} />
        <aside className="apex-workspace-drawer" role="dialog" aria-modal="true" aria-label="Quick access workspace">
          <header className="apex-workspace-drawer-header">
            <div className="flex min-w-0 items-center gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--apex-brand-soft,#dbeafe)] text-[var(--apex-brand,#1d4ed8)]"><BriefcaseBusiness size={18} /></span><div><p className="text-sm font-semibold text-[var(--apex-ink,#0f172a)]">Quick access</p><p className="mt-0.5 text-xs text-slate-500">Your personal workspace</p></div></div>
            <button type="button" onClick={() => setOpen(false)} className="apex-workspace-drawer-close" aria-label="Close quick access"><X size={18} /></button>
          </header>
          <div className="apex-workspace-drawer-content"><WorkspaceSection userId={userId} drawer quickActions={quickActions.map((action) => ({ ...action, onSelect: () => { setOpen(false); action.onSelect(); } }))} /></div>
        </aside>
      </div>
    </ModalPortal>}
  </>;
}
