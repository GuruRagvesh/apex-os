'use client';

import { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { PeoplePopup } from '@apex/shared-ui';

const TYPE_LABEL: Record<string, string> = { ONE_ON_ONE: 'One-on-one', INTERNAL: 'Internal', EXTERNAL: 'External', CUSTOM: 'Custom' };
const PURPOSE_LABEL: Record<string, string> = { REVIEW: 'Review', PLANNING: 'Planning', TRAINING: 'Training / knowledge share', CLIENT: 'Client', STATUS_UPDATE: 'Status update', OTHER: 'Other' };

export function meetingMinutes(meeting: any): number | null {
  if (!meeting?.startedAt || !meeting?.endedAt) return null;
  return Math.max(0, Math.round((new Date(meeting.endedAt).getTime() - new Date(meeting.startedAt).getTime()) / 60_000));
}

/** "Shama · Quick · Internal · 40 min" */
export function meetingSubline(meeting: any): string {
  const minutes = meetingMinutes(meeting);
  return [
    meeting.organizer?.name,
    meeting.kind === 'QUICK' ? 'Quick' : 'Planned',
    meeting.isDepartmental ? 'Departmental' : TYPE_LABEL[meeting.type] ?? meeting.type,
    meeting.purpose ? PURPOSE_LABEL[meeting.purpose] ?? meeting.purpose : null,
    meeting.clientName ? `Client: ${meeting.clientName}` : null,
    minutes !== null ? `${minutes} min` : null,
  ].filter(Boolean).join(' · ');
}

/** Who was in it: everyone named on a quick meeting; those who joined a planned one. */
export function meetingPeople(meeting: any): { label: string; names: string[] } {
  const attendees = meeting?.attendees ?? [];
  if (meeting?.kind === 'QUICK') {
    return { label: 'With', names: attendees.filter((p: any) => p.userId !== meeting.organizer?.id).map((p: any) => p.name) };
  }
  return { label: 'Attended', names: attendees.filter((p: any) => p.status === 'ACCEPTED' || p.status === 'LEFT').map((p: any) => p.name) };
}

const when = (value?: string | null) => (value
  ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  : null);

/**
 * Every meeting waiting for this approver, in one pop-up (owner, 9 Dec 2026,
 * option C): tick the meetings, then Approve or Reject them together. Built on
 * the shared Apex pop-up (DESIGN.md: 20px corners, 16px bold title, × closes it,
 * a click outside never does — these decide recorded time).
 */
export function MeetingApprovalsPopup({ meetings, busy, onDecide, onClose }: {
  meetings: any[];
  busy: boolean;
  onDecide: (ids: string[], approve: boolean) => void;
  onClose: () => void;
}) {
  const ids = useMemo(() => meetings.map((m) => m.id), [meetings]);
  const [picked, setPicked] = useState<string[]>(ids);
  const [openNotes, setOpenNotes] = useState<string[]>([]);
  // A new request arrives ticked; one that was decided elsewhere drops out.
  const [known, setKnown] = useState<string[]>(ids);
  useEffect(() => {
    const fresh = ids.filter((id) => !known.includes(id));
    setPicked((current) => [...current.filter((id) => ids.includes(id)), ...fresh]);
    setKnown(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(',')]);

  const allPicked = picked.length === ids.length && ids.length > 0;
  const toggle = (id: string) => setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  const count = picked.length;

  return (
    <PeoplePopup
      title="Meetings to approve"
      subtitle={meetings.length ? `${meetings.length} waiting` : undefined}
      icon={<ClipboardCheck size={20} aria-hidden="true" />}
      labelledBy="meeting-approvals-title"
      dismissPolicy="data-entry"
      busy={busy}
      onClose={onClose}
      footer={meetings.length ? <>
        <span className="mr-auto text-[12px] text-[var(--text-secondary)]">{count} selected</span>
        <button type="button" disabled={busy || !count} onClick={() => onDecide(picked, false)} className="apex-btn h-10 rounded-[12px] border border-[#B91C1C] bg-[#B91C1C] px-4 text-[14px] font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50">Reject{count ? ` ${count}` : ''}</button>
        <button type="button" disabled={busy || !count} onClick={() => onDecide(picked, true)} className="apex-btn apex-btn-primary h-10 rounded-[12px] px-4 text-[14px] font-semibold disabled:opacity-50">Approve{count ? ` ${count}` : ''}</button>
      </> : undefined}
    >
      {meetings.length === 0 ? (
        <p className="text-[14px] text-[var(--text-secondary)]">This meeting has already been decided.</p>
      ) : (
        <div className="-mx-6 -my-5">
          {meetings.length > 1 && (
            <label className="flex cursor-pointer items-center gap-3 border-b border-[var(--border-subtle)] px-6 py-2.5 text-[12px] text-[var(--text-secondary)]">
              <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={allPicked} onChange={() => setPicked(allPicked ? [] : ids)} />
              Select all
            </label>
          )}
          <ul>
            {meetings.map((meeting) => {
              const people = meetingPeople(meeting);
              const minutes = meetingMinutes(meeting);
              const notesShown = openNotes.includes(meeting.id);
              const line = [
                meeting.organizer?.name,
                meeting.kind === 'QUICK' ? 'Quick' : 'Planned',
                when(meeting.startedAt),
                people.names.length ? `${people.label.toLowerCase()} ${people.names.join(', ')}` : null,
              ].filter(Boolean).join(' · ');
              return (
                <li key={meeting.id} className="flex items-start gap-3 border-b border-[var(--border-subtle)] px-6 py-3 last:border-b-0">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
                    checked={picked.includes(meeting.id)}
                    onChange={() => toggle(meeting.id)}
                    aria-label={`Select ${meeting.agenda}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 truncate text-[14px] font-semibold text-[var(--text-primary)]">{meeting.agenda}</p>
                      {minutes !== null && <span className="shrink-0 text-[12px] text-[var(--text-secondary)]">{minutes} min</span>}
                    </div>
                    <p className="text-[12px] text-[var(--text-secondary)]">{line}</p>
                    <div className="mt-1 flex flex-wrap gap-3">
                      {meeting.notes && (
                        <button type="button" aria-expanded={notesShown} onClick={() => setOpenNotes((c) => (notesShown ? c.filter((x) => x !== meeting.id) : [...c, meeting.id]))} className="text-[12px] font-semibold text-[var(--accent-text)] hover:underline">
                          {notesShown ? 'Hide notes' : 'Show notes'}
                        </button>
                      )}
                      {meeting.ticketId && <a href={`/tickets/${meeting.ticketId}`} className="text-[12px] font-semibold text-[var(--accent-text)] hover:underline">Open ticket</a>}
                    </div>
                    {notesShown && meeting.notes && (
                      <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[14px] bg-[var(--bg-primary)] px-3 py-2 text-[14px] text-[var(--text-primary)]">{meeting.notes}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </PeoplePopup>
  );
}
