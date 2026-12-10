'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Check, UsersRound, X } from 'lucide-react';
import { workdayApi } from '@/lib/api';
import { ModalPortal } from '../ui/ModalPortal';
import { pollWhileHealthy } from '@apex/shared-auth';
import { MeetingApprovalsPopup, meetingPeople, meetingSubline } from './MeetingApprovalCard';

/**
 * Approves or rejects several meetings, one request each, and says how it went.
 * A meeting someone else decided first just drops out of the list.
 */
async function decideMeetings(ids: string[], approve: boolean): Promise<number> {
  const results = await Promise.allSettled(ids.map((id) => workdayApi.decideMeeting(id, approve)));
  const done = results.filter((r) => r.status === 'fulfilled').length;
  const failed = results.length - done;
  if (done) toast.success(`${done} meeting${done === 1 ? '' : 's'} ${approve ? 'approved' : 'rejected'}`);
  if (failed) toast.error(`${failed} could not be saved: already decided, or try again`);
  return done;
}

// The button blue (owner, 2026-11-26) — one blue for every meeting pop-up.
const MEETING_ACCENT = 'var(--accent)';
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
 * for them. Approvals arrive as a notification AND a pop-up (owner, 9 Dec
 * 2026): a request that sits unseen in the bell never gets decided. Opening
 * a notification shows that meeting's card (link: ?meetingApproval=<id>).
 */
export function MeetingInviteCenter() {
  return <>
    <MeetingInvites />
    <Suspense fallback={null}><MeetingApprovalFromLink /></Suspense>
    <Suspense fallback={null}><MeetingApprovalPopup /></Suspense>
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
    refetchInterval: pollWhileHealthy(30_000),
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
      const people = meetingPeople(meeting);
      return <div key={meeting.id} className="space-y-1 border-b border-[var(--border-subtle)] p-3">
        <p className="text-[14px] font-semibold text-[var(--text-primary)]">{meeting.agenda}</p>
        <p className="text-[12px] text-[var(--text-secondary)]">{meetingSubline(meeting)}</p>
        {people.names.length > 0 && <p className="text-[12px] text-[var(--text-secondary)]">{people.label}: {people.names.join(', ')}</p>}
        {meeting.notes && <p className="whitespace-pre-wrap rounded-[12px] bg-[var(--bg-secondary)] px-2.5 py-2 text-[12px] text-[var(--text-primary)]">{meeting.notes}</p>}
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
  const meeting = (approvals ?? []).find((item) => item.id === meetingId) ?? null;

  const decide = async (ids: string[], approve: boolean) => {
    setBusy(true);
    try {
      if (await decideMeetings(ids, approve)) close();
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: ['meeting-v2-approvals'] });
    }
  };

  return <MeetingApprovalsPopup meetings={meeting ? [meeting] : []} busy={busy} onDecide={decide} onClose={close} />;
}

/**
 * The approval pop-up: every meeting waiting for this person in one list
 * (owner, 9 Dec 2026). × hides the ones listed now until the next sign-in (owner, 9 Dec
 * 2026); a new request shows straight away. Only for listed approvers (a
 * Super Admin can still decide any meeting from the bell).
 */
const HIDDEN_KEY = 'apex-meeting-approvals-hidden';

function signInMark(): string {
  if (typeof window === 'undefined') return '';
  return (window.localStorage.getItem('apex_token') ?? '').slice(-24);
}

function readHidden(): string[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) ?? 'null');
    return saved && saved.mark === signInMark() && Array.isArray(saved.ids) ? saved.ids : [];
  } catch {
    return [];
  }
}

function MeetingApprovalPopup() {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Sales CRM pages keep their own bell without meeting approvals.
  const crm = pathname?.startsWith('/sales-crm') ?? false;
  const { data: approvals = [] } = useMeetingApprovals(!crm);
  const [hidden, setHidden] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setHidden(readHidden()); }, []);

  const waiting = useMemo(
    () => approvals.filter((meeting: any) => meeting.isApprover && !meeting.isOrganizer && !hidden.includes(meeting.id)),
    [approvals, hidden],
  );
  // The notification's own card is open: don't stack a second one.
  if (crm || searchParams.get('meetingApproval') || !waiting.length) return null;

  const hideAll = () => {
    const ids = [...new Set([...hidden, ...waiting.map((m: any) => m.id)])];
    setHidden(ids);
    try { window.localStorage.setItem(HIDDEN_KEY, JSON.stringify({ mark: signInMark(), ids })); } catch { /* private mode */ }
  };

  const decide = async (ids: string[], approve: boolean) => {
    setBusy(true);
    try {
      await decideMeetings(ids, approve);
    } finally {
      setBusy(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['meeting-v2-approvals'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications-count'] }),
      ]);
    }
  };

  return <MeetingApprovalsPopup meetings={waiting} busy={busy} onDecide={decide} onClose={hideAll} />;
}
