'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useConfirmDialog } from '@apex/shared-ui';
import toast from 'react-hot-toast';
import { CalendarClock, ClipboardPen, Plus, X, Zap } from 'lucide-react';
import { workdayApi } from '@/lib/api';
import { ModalPortal } from '../ui/ModalPortal';
import { MeetingStartModal } from './MeetingStartModal';
import { openQuickMeetingDetails, usePendingQuickMeetings } from './quick-meeting-store';

/**
 * The Meeting button's first step: a quick meeting (work pauses now, details
 * after) or a planned meeting (people and approvers first, now or later today).
 */
export function MeetingChooser({ onClose, onStarted, canStartNew = true }: { onClose: () => void; onStarted: () => void; canStartNew?: boolean }) {
  const queryClient = useQueryClient();
  const [planned, setPlanned] = useState(false);
  // Quick meetings still waiting for details (owner, 10 Dec 2026): the menu first asks
  // "Past meeting details" or "New meeting"; New meeting then offers Quick or Planned.
  const pendingCount = usePendingQuickMeetings().length;
  const [newMeeting, setNewMeeting] = useState(false);
  const askFirst = pendingCount > 0 && !newMeeting;
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const { confirm, dialog } = useConfirmDialog();
  // Meetings you planned for later today that have not started (owner, 2026-11-26):
  // listed here so you can cancel one; everyone invited is told in the bell.
  const { data: plannedToday = [] } = useQuery<any[]>({
    queryKey: ['meeting-v2-planned'],
    queryFn: () => workdayApi.getPlannedMeetingsV2() as Promise<any[]>,
    staleTime: 15_000,
  });

  if (planned) return <MeetingStartModal onClose={onClose} onStarted={onStarted} />;

  const startQuick = async () => {
    if (starting) return;
    setStarting(true);
    try {
      await workdayApi.startQuickMeeting();
      toast.success('Quick meeting started');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workday-today'] }),
        queryClient.invalidateQueries({ queryKey: ['meeting-v2-active'] }),
      ]);
      onStarted();
    } catch (error: any) {
      toast.error(error?.message || 'The meeting could not be started');
    } finally {
      setStarting(false);
    }
  };

  const cancelPlanned = async (meeting: any) => {
    const at = meeting.scheduledStartAt ? new Date(meeting.scheduledStartAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '';
    if (!(await confirm({ title: 'Cancel this meeting?', message: `“${meeting.agenda}”${at ? ` at ${at}` : ''} will be cancelled. Everyone invited gets “Meeting cancelled” in the bell.`, confirmLabel: 'Cancel meeting', cancelLabel: 'Keep meeting' }))) return;
    setCancelling(meeting.id);
    try {
      await workdayApi.cancelMeetingV2(meeting.id);
      toast.success('Meeting cancelled. Nothing was recorded.');
    } catch (error: any) {
      toast.error(error?.message || 'The meeting could not be cancelled');
    } finally {
      setCancelling(null);
      await queryClient.invalidateQueries({ queryKey: ['meeting-v2-planned'] });
    }
  };

  const option = 'flex w-full items-start gap-4 rounded-panel border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 text-left transition hover:border-[var(--accent)] hover:bg-[var(--bg-secondary)] disabled:opacity-60';

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <section className="apex-scale-in apex-modal w-full max-w-md overflow-hidden rounded-panel" role="dialog" aria-modal="true" aria-labelledby="meeting-chooser-title">
          <header className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
            <h2 id="meeting-chooser-title" className="text-xl font-bold text-[var(--text-primary)]">Meeting</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
          </header>
          {askFirst ? <div className="space-y-3 px-6 py-5">
            <button type="button" onClick={() => { onClose(); openQuickMeetingDetails(); }} className={option} autoFocus>
              <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-[var(--accent)] text-white"><ClipboardPen size={18} aria-hidden="true" />
                <span className="absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#B91C1C] px-1 text-[11px] font-bold leading-none text-white ring-2 ring-[var(--surface-card)]">{pendingCount > 9 ? '9+' : pendingCount}</span>
              </span>
              <span>
                <strong className="block text-base text-[var(--text-primary)]">Past meeting details</strong>
                <span className="mt-0.5 block text-sm text-[var(--text-secondary)]">{pendingCount === 1 ? '1 quick meeting needs details' : `${pendingCount} quick meetings need details`}</span>
              </span>
            </button>
            {canStartNew && <button type="button" onClick={() => setNewMeeting(true)} className={option}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-[var(--accent)] text-[var(--accent)]"><Plus size={18} aria-hidden="true" /></span>
              <span>
                <strong className="block text-base text-[var(--text-primary)]">New meeting</strong>
                <span className="mt-0.5 block text-sm text-[var(--text-secondary)]">Quick or planned</span>
              </span>
            </button>}
          </div> : <div className="space-y-3 px-6 py-5">
            <button type="button" onClick={startQuick} disabled={starting} className={option} autoFocus>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-[var(--accent)] text-white"><Zap size={18} aria-hidden="true" /></span>
              <span>
                <strong className="block text-base text-[var(--text-primary)]">{starting ? 'Starting…' : 'Quick meeting'}</strong>
                <span className="mt-0.5 block text-sm text-[var(--text-secondary)]">Pause now. Add the details when you’re back.</span>
              </span>
            </button>
            <button type="button" onClick={() => setPlanned(true)} disabled={starting} className={option}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-[var(--accent)] text-[var(--accent)]"><CalendarClock size={18} aria-hidden="true" /></span>
              <span>
                <strong className="block text-base text-[var(--text-primary)]">Planned meeting</strong>
                <span className="mt-0.5 block text-sm text-[var(--text-secondary)]">Invite people now or for later today.</span>
              </span>
            </button>
            {plannedToday.length > 0 && <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
              <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">Planned today</p>
              {plannedToday.map((meeting: any) => {
                const at = meeting.scheduledStartAt ? new Date(meeting.scheduledStartAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '';
                const accepted = (meeting.attendees ?? []).filter((p: any) => p.status === 'ACCEPTED').length;
                const invited = (meeting.attendees ?? []).filter((p: any) => p.status === 'INVITED').length;
                return <div key={meeting.id} className="flex items-center gap-3 rounded-[12px] border border-[var(--border-primary)] px-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-[14px] text-[var(--text-primary)]">{meeting.agenda}</strong>
                    <span className="block text-[12px] text-[var(--text-secondary)]">{at}{accepted ? ` · ${accepted} accepted` : ''}{invited ? ` · ${invited} invited` : ''}</span>
                  </span>
                  <button type="button" onClick={() => cancelPlanned(meeting)} disabled={cancelling === meeting.id}
                    className="inline-flex h-8 items-center rounded-[12px] bg-[#B91C1C] px-3 text-[12px] font-semibold text-white hover:bg-[#991818] disabled:opacity-50">{cancelling === meeting.id ? 'Cancelling…' : 'Cancel'}</button>
                </div>;
              })}
            </div>}
          </div>}
          {dialog}
        </section>
      </div>
    </ModalPortal>
  );
}
