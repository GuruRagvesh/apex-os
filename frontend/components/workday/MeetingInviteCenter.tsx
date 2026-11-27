'use client';

import { Suspense, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Check, ClipboardCheck, UsersRound, X } from 'lucide-react';
import { workdayApi } from '@/lib/api';
import { ModalPortal } from '../ui/ModalPortal';
import { pollWhileHealthy } from '@apex/shared-auth';

// The button blue (owner, 2026-11-26) — one blue for every meeting pop-up.
const MEETING_ACCENT = '#18468B';
const TYPE_LABEL: Record<string, string> = { ONE_ON_ONE: 'One-on-one', INTERNAL: 'Internal', EXTERNAL: 'External', CUSTOM: 'Custom' };
const PURPOSE_LABEL: Record<string, string> = { REVIEW: 'Review', PLANNING: 'Planning', TRAINING: 'Training / knowledge share', CLIENT: 'Client', STATUS_UPDATE: 'Status update', OTHER: 'Other' };

function meetingLine(meeting: any) {
  return [
    meeting.isDepartmental ? 'Departmental' : TYPE_LABEL[meeting.type] ?? meeting.type,
    meeting.purpose ? PURPOSE_LABEL[meeting.purpose] ?? meeting.purpose : null,
    meeting.clientName ? `Client: ${meeting.clientName}` : null,
  ].filter(Boolean).join(' · ');
}

const clock = (value?: string | null) => (value ? new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');

function minutesBetween(start?: string | null, end?: string | null) {
  if (!start || !end) return null;
  return Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60_000));
}

/**
 * Meeting invites and approvals, shown on whatever Apex page the person is on.
 *
 * Invites open as a flickering popup over the whole screen: Approve & join
 * pauses their work and opens the meeting; Reject means nothing is recorded
 * for them. Approvals arrive as notifications; opening one shows that
 * meeting's Approve / Reject card (link: ?meetingApproval=<id>).
 */
export function MeetingInviteCenter() {
  return <>
    <MeetingInvites />
    <Suspense fallback={null}><MeetingApprovalFromLink /></Suspense>
  </>;
}

function MeetingInvites() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const { data: invites = [] } = useQuery<any[]>({
    queryKey: ['meeting-v2-invites'],
    queryFn: () => workdayApi.getMeetingInvites() as Promise<any[]>,
    refetchInterval: pollWhileHealthy(15_000),
    refetchOnWindowFocus: true,
  });
  const invite = invites[0] ?? null;
  // A planned meeting that starts later today: accepting books the place.
  const later = invite?.status === 'PENDING' && invite?.scheduledStartAt ? clock(invite.scheduledStartAt) : null;

  const respond = async (meetingId: string, accept: boolean) => {
    setBusy(meetingId);
    try {
      const result = await workdayApi.respondToMeetingInvite(meetingId, accept) as any;
      if (!accept) toast.success('Invite declined. Nothing is recorded for you.');
      else if (result?.scheduled) toast.success(`Accepted. Your work pauses for it at ${later ?? 'the start time'}.`);
      else if (result?.recorded) toast.success('You joined the meeting.');
      else toast.success('Joined. Start your workday for the meeting time to count.');
    } catch (error: any) {
      toast.error(error?.message || 'Your answer could not be saved');
    } finally {
      setBusy(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['meeting-v2-invites'] }),
        queryClient.invalidateQueries({ queryKey: ['workday-today'] }),
        queryClient.invalidateQueries({ queryKey: ['meeting-v2-active'] }),
      ]);
    }
  };

  return (
    <>
      {invite && (
        <ModalPortal>
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}>
            <section className="apex-scale-in apex-meeting-invite-card w-full max-w-md overflow-hidden rounded-3xl bg-white" role="alertdialog" aria-modal="true" aria-labelledby="meeting-invite-title" aria-describedby="meeting-invite-body">
              <div className="flex items-center gap-3 bg-gradient-to-r from-[#142A73] to-[#2A4DB0] px-6 py-5">
                <span className="apex-meeting-invite-dot h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: '#A9E5E3' }} />
                <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-white/15 text-white"><UsersRound size={16} /></div>
                <div className="flex-1">
                  <h2 id="meeting-invite-title" className="text-base font-semibold text-white">{later ? `Meeting at ${later}` : 'Join the meeting?'}</h2>
                  <p className="mt-0.5 text-xs text-white/75">{invites.length > 1 ? `${invites.length} invites waiting` : 'You have been added to a meeting'}</p>
                </div>
              </div>
              <div id="meeting-invite-body" className="space-y-3 px-6 py-5">
                <p className="text-sm text-slate-700"><b>{invite.organizer?.name}</b> added you to <b>&ldquo;{invite.agenda}&rdquo;</b>{later ? <> at <b>{later}</b></> : null}.</p>
                <p className="text-xs font-semibold text-slate-500">{meetingLine(invite)}</p>
                {invite.attendees?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {invite.attendees.map((person: any) => (
                      <span key={person.userId ?? person.name} className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${person.status === 'ACCEPTED' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                        {person.name}{person.status === 'ACCEPTED' ? ' · joined' : person.status === 'REJECTED' ? ' · declined' : ''}
                      </span>
                    ))}
                  </div>
                )}
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">{later ? `If you accept, your work pauses for it at ${later}. If you reject, nothing is recorded for you.` : 'If you approve, your work pauses and your meeting time is recorded from now. If you reject, nothing is recorded for you.'}</p>
              </div>
              <div className="flex items-center justify-end gap-2 rounded-b-3xl border-t border-slate-200 bg-slate-50 px-6 py-4">
                <button type="button" disabled={busy === invite.id} onClick={() => respond(invite.id, false)} className="inline-flex items-center gap-1.5 rounded-xl bg-[#B91C1C] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#991818] disabled:opacity-50"><X size={15} />Reject</button>
                <button type="button" disabled={busy === invite.id} onClick={() => respond(invite.id, true)} autoFocus className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white transition-colors hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: MEETING_ACCENT }}><Check size={15} />{later ? 'Accept' : <>Approve &amp; join</>}</button>
              </div>
            </section>
          </div>
        </ModalPortal>
      )}

    </>
  );
}

/** Meetings waiting for this person's approval (approvers only; empty for everyone else). */
export function useMeetingApprovals(enabled = true) {
  return useQuery<any[]>({
    queryKey: ['meeting-v2-approvals'],
    queryFn: () => workdayApi.getMeetingApprovals() as Promise<any[]>,
    enabled,
    refetchInterval: pollWhileHealthy(60_000),
    refetchOnWindowFocus: true,
  });
}

/**
 * The bell's "To approve" list (owner, 2026-11-26): approvals live in the
 * notifications only — no corner stack. Same details and the same decision
 * rules as the approval card; Reject red, Approve blue.
 */
export function MeetingApprovalsList({ onOpenTicket }: { onOpenTicket?: (href: string) => void }) {
  const queryClient = useQueryClient();
  const { data: approvals = [], isLoading } = useMeetingApprovals();
  const [busy, setBusy] = useState<string | null>(null);

  const decide = async (meetingId: string, approve: boolean) => {
    setBusy(meetingId);
    try {
      await workdayApi.decideMeeting(meetingId, approve);
      toast.success(approve ? 'Meeting approved' : 'Meeting rejected');
    } catch (error: any) {
      toast.error(error?.message || 'Your decision could not be saved');
    } finally {
      setBusy(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['meeting-v2-approvals'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications-count'] }),
      ]);
    }
  };

  if (isLoading) return <p className="px-3 py-6 text-center text-[14px] text-[var(--text-tertiary)]">Loading…</p>;
  if (!approvals.length) return <p className="px-3 py-6 text-center text-[14px] text-[var(--text-tertiary)]">Nothing waiting for your approval</p>;
  return <>
    {approvals.map((meeting: any) => {
      const minutes = minutesBetween(meeting.startedAt, meeting.endedAt);
      const joined = (meeting.attendees ?? []).filter((p: any) => p.status === 'ACCEPTED' || p.status === 'LEFT').map((p: any) => p.name);
      const mentioned = (meeting.attendees ?? []).filter((p: any) => p.userId !== meeting.organizer?.id).map((p: any) => p.name);
      return <div key={meeting.id} className="space-y-1 border-b border-[var(--border-subtle)] p-3">
        <p className="text-[14px] font-semibold text-[var(--text-primary)]">{meeting.agenda}</p>
        <p className="text-[12px] text-[var(--text-secondary)]">{meeting.organizer?.name} · {meeting.kind === 'QUICK' ? 'Quick · ' : ''}{meetingLine(meeting)}{minutes !== null ? ` · ${minutes} min` : ''}</p>
        {meeting.kind === 'QUICK'
          ? mentioned.length > 0 && <p className="text-[12px] text-[var(--text-secondary)]">With: {mentioned.join(', ')}</p>
          : joined.length > 0 && <p className="text-[12px] text-[var(--text-secondary)]">Attended: {joined.join(', ')}</p>}
        {meeting.ticketId && <button type="button" onClick={() => onOpenTicket?.(`/tickets/${meeting.ticketId}`)} className="text-[12px] font-semibold text-[var(--accent)] hover:underline">Open ticket</button>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" disabled={busy === meeting.id} onClick={() => decide(meeting.id, false)} className="inline-flex h-8 items-center rounded-[12px] bg-[#B91C1C] px-3 text-[12px] font-semibold text-white hover:bg-[#991818] disabled:opacity-50">Reject</button>
          <button type="button" disabled={busy === meeting.id} onClick={() => decide(meeting.id, true)} className="inline-flex h-8 items-center rounded-[12px] bg-[var(--accent)] px-3 text-[12px] font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50">Approve</button>
        </div>
      </div>;
    })}
  </>;
}

/** One meeting's Approve / Reject card, opened from its notification. */
function MeetingApprovalFromLink() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const meetingId = searchParams.get('meetingApproval');
  const [busy, setBusy] = useState(false);
  const { data: approvals, isFetched } = useQuery<any[]>({
    queryKey: ['meeting-v2-approvals'],
    queryFn: () => workdayApi.getMeetingApprovals() as Promise<any[]>,
    enabled: Boolean(meetingId),
  });

  const close = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('meetingApproval');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  if (!meetingId || !isFetched) return null;
  const meeting = (approvals ?? []).find((item) => item.id === meetingId);

  const decide = async (approve: boolean) => {
    setBusy(true);
    try {
      await workdayApi.decideMeeting(meetingId, approve);
      toast.success(approve ? 'Meeting approved' : 'Meeting rejected');
      close();
    } catch (error: any) {
      toast.error(error?.message || 'Your decision could not be saved');
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: ['meeting-v2-approvals'] });
    }
  };

  const minutes = meeting ? minutesBetween(meeting.startedAt, meeting.endedAt) : null;
  const joined = (meeting?.attendees ?? []).filter((p: any) => p.status === 'ACCEPTED' || p.status === 'LEFT').map((p: any) => p.name);
  const mentioned = (meeting?.attendees ?? []).filter((p: any) => p.userId !== meeting?.organizer?.id).map((p: any) => p.name);

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9990] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={close}>
        <section className="apex-scale-in apex-modal w-full max-w-md overflow-hidden rounded-panel" role="dialog" aria-modal="true" aria-labelledby="meeting-approval-title" onClick={(event) => event.stopPropagation()}>
          <header className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
            <h2 id="meeting-approval-title" className="flex items-center gap-2 text-xl font-bold text-[var(--text-primary)]"><ClipboardCheck size={18} aria-hidden="true" />Meeting approval</h2>
            <button type="button" onClick={close} aria-label="Close" className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
          </header>
          {meeting ? (
            <>
              <div className="space-y-1 px-6 py-5">
                <p className="text-base font-semibold text-[var(--text-primary)]">{meeting.agenda}</p>
                <p className="text-sm text-[var(--text-secondary)]">{meeting.organizer?.name} · {meeting.kind === 'QUICK' ? 'Quick · ' : ''}{meetingLine(meeting)}{minutes !== null ? ` · ${minutes} min` : ''}</p>
                {meeting.kind === 'QUICK'
                  ? mentioned.length > 0 && <p className="text-sm text-[var(--text-secondary)]">With: {mentioned.join(', ')}</p>
                  : joined.length > 0 && <p className="text-sm text-[var(--text-secondary)]">Attended: {joined.join(', ')}</p>}
                {meeting.ticketId && <a href={`/tickets/${meeting.ticketId}`} className="inline-block pt-1 text-sm font-semibold text-[var(--accent)] hover:underline">Open ticket</a>}
              </div>
              <footer className="flex justify-end gap-2 border-t border-[var(--border-subtle)] px-6 py-4">
                <button type="button" disabled={busy} onClick={() => decide(false)} className="apex-btn rounded-control border border-[#B91C1C] bg-[#B91C1C] text-white hover:bg-[#991B1B]">Reject</button>
                <button type="button" disabled={busy} onClick={() => decide(true)} className="apex-btn apex-btn-primary rounded-control">Approve</button>
              </footer>
            </>
          ) : (
            <p className="px-6 py-5 text-sm text-[var(--text-secondary)]">This meeting has already been decided.</p>
          )}
        </section>
      </div>
    </ModalPortal>
  );
}
