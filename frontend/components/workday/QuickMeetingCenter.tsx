'use client';

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Search, UsersRound, X } from 'lucide-react';
import { workdayApi } from '@/lib/api';
import { ModalPortal } from '../ui/ModalPortal';
import {
  closeQuickMeetingDetails,
  openQuickMeetingDetails,
  PENDING_QUICK_MEETINGS_KEY,
  useQuickMeetingDetailsOpen,
  usePendingQuickMeetings,
  type PendingQuickMeeting,
} from './quick-meeting-store';
import styles from './quick-meeting.module.css';
import { MeetingApproverPicker } from './MeetingApproverPicker';

const TYPES = [
  { id: 'ONE_ON_ONE', label: 'One-on-one' },
  { id: 'INTERNAL', label: 'Internal' },
  { id: 'EXTERNAL', label: 'External' },
  { id: 'CUSTOM', label: 'Custom' },
];

type Person = { id: string; name: string; role: string; departmentName: string | null };

const clock = (value: string | Date) => new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const hhmm = (value: string | Date) => {
  const date = new Date(value);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

/**
 * Quick meetings, on every Apex page: the details form asked on Resume, and a
 * shaking reminder while any quick meeting is still waiting for its details.
 */
export function QuickMeetingCenter() {
  const pending = usePendingQuickMeetings();
  const isOpen = useQuickMeetingDetailsOpen();
  const current = pending[0] ?? null;

  if (!current) return null;
  return (
    <>
      {isOpen
        ? <QuickMeetingDetailsModal key={current.id} meeting={current} remaining={pending.length} />
        : (
          <ModalPortal>
            <button type="button" onClick={openQuickMeetingDetails} className={`${styles.reminder} apex-btn apex-btn-primary`} aria-label="Add your quick meeting details">
              <UsersRound size={16} aria-hidden="true" />
              {pending.length > 1 ? `${pending.length} quick meetings need details` : 'Add quick meeting details'}
            </button>
          </ModalPortal>
        )}
    </>
  );
}

function QuickMeetingDetailsModal({ meeting, remaining }: { meeting: PendingQuickMeeting; remaining: number }) {
  const queryClient = useQueryClient();
  const [agenda, setAgenda] = useState('');
  const [type, setType] = useState('');
  const [query, setQuery] = useState('');
  const [withIds, setWithIds] = useState<string[]>([]);
  const [endedEarlier, setEndedEarlier] = useState(false);
  const [endTime, setEndTime] = useState(hhmm(meeting.endAt));
  const [saving, setSaving] = useState(false);
  const [approverIds, setApproverIds] = useState<string[] | null>(null);
  const [notes, setNotes] = useState(meeting.note ?? '');

  const { data: options } = useQuery<{ people: Person[] }>({
    queryKey: ['meeting-v2-options'],
    queryFn: () => workdayApi.getMeetingV2Options() as Promise<{ people: Person[] }>,
    staleTime: 60_000,
  });
  const people = options?.people ?? [];
  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const matches = query.trim()
    ? people.filter((p) => !withIds.includes(p.id) && p.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6)
    : [];

  const minutes = Math.max(0, Math.round((new Date(meeting.endAt).getTime() - new Date(meeting.startAt).getTime()) / 60_000));
  const endedAt = (() => {
    if (!endedEarlier) return null;
    const [h, m] = endTime.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    const date = new Date(meeting.endAt);
    date.setHours(h, m, 0, 0);
    return date;
  })();
  const problem = agenda.trim().length < 3
    ? 'Add the agenda.'
    : !type
      ? 'Choose the type of meeting.'
      : endedEarlier && (!endedAt || endedAt <= new Date(meeting.startAt) || endedAt > new Date(meeting.endAt))
        ? `The end time must be between ${clock(meeting.startAt)} and ${clock(meeting.endAt)}.`
        : null;

  const save = async () => {
    if (problem) return;
    setSaving(true);
    try {
      const result = await workdayApi.saveQuickMeetingDetails(meeting.id, {
        agenda: agenda.trim(),
        type,
        participantIds: withIds,
        endedAt: endedAt ? endedAt.toISOString() : undefined,
        approverIds: approverIds ?? undefined,
        notes: notes.trim() ? notes : undefined,
      }) as any;
      // Someone in the meeting sent it first: this one joined theirs (owner, 9 Dec 2026).
      if (result?.filledByName) toast.success(`Already filled by ${result.filledByName}`);
      else toast.success(result?.approverName ? `Sent to ${result.approverName} for approval` : 'Meeting recorded');
      await queryClient.invalidateQueries({ queryKey: PENDING_QUICK_MEETINGS_KEY });
      // Keep the form open for the next one, if there is one.
      if (remaining <= 1) closeQuickMeetingDetails();
    } catch (error: any) {
      toast.error(error?.message || 'The meeting details could not be saved');
      await queryClient.invalidateQueries({ queryKey: PENDING_QUICK_MEETINGS_KEY });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}>
        <section className="apex-scale-in apex-modal flex max-h-[calc(100vh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-panel" role="dialog" aria-modal="true" aria-labelledby="quick-meeting-title">
          <header className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
            <div>
              <h2 id="quick-meeting-title" className="text-xl font-bold text-[var(--text-primary)]">Quick meeting</h2>
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{clock(meeting.startAt)} – {clock(meeting.endAt)} · {minutes} min</p>
            </div>
            <button type="button" onClick={closeQuickMeetingDetails} aria-label="Fill in later" className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
          </header>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">Agenda</span>
              <input value={agenda} onChange={(event) => setAgenda(event.target.value)} maxLength={200} autoFocus placeholder="What was it about?" className="apex-input w-full" />
            </label>

            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">Type</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {TYPES.map((item) => (
                  <button key={item.id} type="button" aria-pressed={type === item.id} onClick={() => setType(item.id)}
                    className={`rounded-control border px-3 py-2 text-sm font-semibold transition ${type === item.id ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-primary)] text-[var(--text-secondary)] hover:border-[var(--accent)]'}`}>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">People in the meeting</span>
              {withIds.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">
                {withIds.map((id) => <span key={id} className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] py-1 pl-2.5 pr-1 text-xs font-semibold text-[var(--text-primary)]">
                  {peopleById.get(id)?.name ?? id}
                  <button type="button" onClick={() => setWithIds((current) => current.filter((x) => x !== id))} aria-label={`Remove ${peopleById.get(id)?.name ?? ''}`} className="rounded-full p-0.5 hover:bg-[var(--bg-tertiary)]"><X size={12} /></button>
                </span>)}
              </div>}
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" aria-hidden="true" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search a name" aria-label="Search people" className="apex-input w-full pl-9" />
              </div>
              {matches.length > 0 && <ul className="mt-1 divide-y divide-[var(--border-subtle)] rounded-control border border-[var(--border-subtle)]">
                {matches.map((person) => <li key={person.id}>
                  <button type="button" onClick={() => { setWithIds((current) => [...current, person.id]); setQuery(''); }} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-[var(--bg-secondary)]">
                    <span className="font-medium text-[var(--text-primary)]">{person.name}</span>
                    <span className="text-xs text-[var(--text-tertiary)]">{person.departmentName ?? ''}</span>
                  </button>
                </li>)}
              </ul>}
            </div>

            <MeetingApproverPicker participantIds={withIds} value={approverIds} onChange={setApproverIds} />

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">Notes</span>
              <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={5000} rows={3} placeholder="Meeting notes" className="apex-input w-full resize-y" />
            </label>

            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">Did it end when you resumed?</span>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" aria-pressed={!endedEarlier} onClick={() => setEndedEarlier(false)}
                  className={`rounded-control border px-3 py-2 text-sm font-semibold transition ${!endedEarlier ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-primary)] text-[var(--text-secondary)] hover:border-[var(--accent)]'}`}>Yes</button>
                <button type="button" aria-pressed={endedEarlier} onClick={() => setEndedEarlier(true)}
                  className={`rounded-control border px-3 py-2 text-sm font-semibold transition ${endedEarlier ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-primary)] text-[var(--text-secondary)] hover:border-[var(--accent)]'}`}>No, it ended at</button>
                {endedEarlier && <input type="time" value={endTime} min={hhmm(meeting.startAt)} max={hhmm(meeting.endAt)} onChange={(event) => setEndTime(event.target.value)} aria-label="Meeting ended at" className="apex-input w-32" />}
              </div>
            </div>
          </div>

          <footer className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-6 py-4">
            <span className="text-xs text-[var(--color-danger)]">{agenda || type ? problem ?? '' : ''}</span>
            <div className="flex flex-shrink-0 gap-2">
              <button type="button" onClick={closeQuickMeetingDetails} className="apex-btn apex-btn-secondary rounded-control !border-[var(--accent)] !text-[var(--accent)]">Fill later</button>
              <button type="button" onClick={save} disabled={saving || Boolean(problem)} className="apex-btn apex-btn-primary rounded-control">{saving ? 'Sending…' : 'Send for approval'}</button>
            </div>
          </footer>
        </section>
      </div>
    </ModalPortal>
  );
}
