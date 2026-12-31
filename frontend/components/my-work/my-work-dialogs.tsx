'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarDays, Check, Send, Trash2, X } from 'lucide-react';
import { myWorkApi, ticketsApi, type MyWorkTicket, type TicketRequestKind, type TicketRequestToDecide } from '@apex/operations-tickets-lifecycle/api';
import { PeoplePopup, peopleBtn } from '@apex/shared-ui';

export const FIELD = 'w-full rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-3 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)]';
export const LABEL = 'mb-1.5 block text-[14px] font-semibold text-[var(--text-primary)]';

export function Failure({ error, fallback }: { error: unknown; fallback: string }) {
  if (!error) return null;
  return <p role="alert" className="m-0 text-[14px] font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">{(error as { message?: string }).message || fallback}</p>;
}

interface Props { ticket: MyWorkTicket; onDone: () => void; onClose: () => void }

export function PlanDateDialog({ ticket, today, onDone, onClose }: Props & { today: string }) {
  const [date, setDate] = useState(ticket.due.dueDay ?? '');
  const save = useMutation({ mutationFn: () => myWorkApi.planDate(ticket.id, date), onSuccess: onDone });
  return (
    <PeoplePopup title={ticket.due.dueDay ? 'Change the due date' : 'Set a due date'} subtitle={`${ticket.ticketId} · ${ticket.title}`} icon={<CalendarDays size={18} />} onClose={onClose} busy={save.isPending} width={440}
      footer={<>
        <button type="button" className={peopleBtn.outline} disabled={save.isPending} onClick={onClose}>Cancel</button>
        <button type="button" className={peopleBtn.primary} disabled={!date || date === ticket.due.dueDay || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save date'}</button>
      </>}>
      <div>
        <label htmlFor="plan-date" className={LABEL}>Due date</label>
        <input id="plan-date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className={`${FIELD} h-10`} />
      </div>
      <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)]">The change is written to the ticket&apos;s history. Once a ticket is late, you ask your team lead for a new date.</p>
      <Failure error={save.error} fallback="The date could not be saved. Please try again." />
    </PeoplePopup>
  );
}

export function DropDialog({ ticket, onDone, onClose }: Props) {
  const [reason, setReason] = useState('');
  const drop = useMutation({ mutationFn: () => myWorkApi.drop(ticket.id, reason.trim()), onSuccess: onDone });
  return (
    <PeoplePopup title="Drop this ticket" subtitle={`${ticket.ticketId} · ${ticket.title}`} icon={<Trash2 size={18} />} onClose={onClose} busy={drop.isPending} width={440}
      footer={<>
        <button type="button" className={peopleBtn.outline} disabled={drop.isPending} onClick={onClose}>Cancel</button>
        <button type="button" className={peopleBtn.danger} disabled={!reason.trim() || drop.isPending} onClick={() => drop.mutate()}>{drop.isPending ? 'Dropping…' : 'Drop ticket'}</button>
      </>}>
      <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)]">The ticket is closed and cannot be reopened. Your reason stays on it as a comment.</p>
      <div>
        <label htmlFor="drop-reason" className={LABEL}>Why is it not needed?</label>
        <textarea id="drop-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className={`${FIELD} py-2`} />
      </div>
      <Failure error={drop.error} fallback="The ticket could not be dropped. Please try again." />
    </PeoplePopup>
  );
}

const ASK: Record<TicketRequestKind, { title: string; about: string }> = {
  REASSIGN: { title: 'Ask to hand over', about: 'Your team lead decides, and chooses who takes the ticket. Until then it stays yours.' },
  CANCEL: { title: 'Ask to cancel', about: 'Your team lead decides. If they agree, the ticket is closed with your reason as a comment.' },
  DUE_DATE: { title: 'Ask for a new date', about: 'This ticket is late, so your team lead decides on a new date. The first date stays on record.' },
};

export function AskDialog({ ticket, kind, today, onDone, onClose }: Props & { kind: TicketRequestKind; today: string }) {
  const [reason, setReason] = useState('');
  const [date, setDate] = useState('');
  const needsDate = kind === 'DUE_DATE';
  const send = useMutation({ mutationFn: () => myWorkApi.ask(ticket.id, { kind, reason: reason.trim(), ...(needsDate ? { dueDate: date } : {}) }), onSuccess: onDone });
  return (
    <PeoplePopup title={ASK[kind].title} subtitle={`${ticket.ticketId} · ${ticket.title}`} icon={<Send size={18} />} onClose={onClose} busy={send.isPending} width={440}
      footer={<>
        <button type="button" className={peopleBtn.outline} disabled={send.isPending} onClick={onClose}>Cancel</button>
        <button type="button" className={peopleBtn.primary} disabled={!reason.trim() || (needsDate && !date) || send.isPending} onClick={() => send.mutate()}>{send.isPending ? 'Sending…' : 'Send request'}</button>
      </>}>
      <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)]">{ASK[kind].about}</p>
      {needsDate && (
        <div>
          <label htmlFor="ask-date" className={LABEL}>New date</label>
          <input id="ask-date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className={`${FIELD} h-10`} />
        </div>
      )}
      <div>
        <label htmlFor="ask-reason" className={LABEL}>Why?</label>
        <textarea id="ask-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className={`${FIELD} py-2`} />
      </div>
      <Failure error={send.error} fallback="The request could not be sent. Please try again." />
    </PeoplePopup>
  );
}

const APPROVE: Record<TicketRequestKind, string> = {
  REASSIGN: 'The ticket moves to the person you choose.',
  CANCEL: 'The ticket is closed and cannot be reopened.',
  DUE_DATE: 'The due date changes to the date asked for. The change is written to the history.',
};

export function DecideDialog({ request, approve, onDone, onClose }: { request: TicketRequestToDecide; approve: boolean; onDone: () => void; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const choose = approve && request.kind === 'REASSIGN';
  const people = useQuery<Array<{ id: string; name: string }>>({ queryKey: ['tickets', 'assignable-people'], queryFn: () => ticketsApi.getAssignablePeople() as Promise<Array<{ id: string; name: string }>>, enabled: choose });
  const decide = useMutation({
    mutationFn: () => myWorkApi.decide(request.id, { approve, ...(note.trim() ? { note: note.trim() } : {}), ...(choose ? { assigneeId } : {}) }),
    onSuccess: onDone,
  });
  const missing = approve ? choose && !assigneeId : !note.trim();
  return (
    <PeoplePopup title={approve ? 'Approve the request' : 'Decline the request'} subtitle={`${request.ticket.ticketId} · ${request.ticket.title}`} icon={approve ? <Check size={18} /> : <X size={18} />} onClose={onClose} busy={decide.isPending} width={440}
      footer={<>
        <button type="button" className={peopleBtn.outline} disabled={decide.isPending} onClick={onClose}>Cancel</button>
        <button type="button" className={approve ? peopleBtn.primary : peopleBtn.danger} disabled={missing || decide.isPending} onClick={() => decide.mutate()}>{decide.isPending ? 'Saving…' : approve ? 'Approve' : 'Decline'}</button>
      </>}>
      {approve && <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)]">{APPROVE[request.kind]}</p>}
      {choose && (
        <div>
          <label htmlFor="decide-person" className={LABEL}>Give it to</label>
          <select id="decide-person" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className={`${FIELD} h-10`}>
            <option value="">{people.isLoading ? 'Loading people…' : 'Choose a person'}</option>
            {(people.data ?? []).filter((p) => p.id !== request.requestedBy.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      )}
      <div>
        <label htmlFor="decide-note" className={LABEL}>{approve ? 'Note (optional)' : 'Why do you decline?'}</label>
        <textarea id="decide-note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={`${FIELD} py-2`} />
      </div>
      <Failure error={people.error} fallback="The list of people could not be loaded." />
      <Failure error={decide.error} fallback="The decision could not be saved. Please try again." />
    </PeoplePopup>
  );
}
