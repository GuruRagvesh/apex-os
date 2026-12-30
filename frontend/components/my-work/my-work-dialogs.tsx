'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CalendarDays, Trash2 } from 'lucide-react';
import { myWorkApi, type MyWorkTicket } from '@apex/operations-tickets-lifecycle/api';
import { PeoplePopup, peopleBtn } from '@apex/shared-ui';

const FIELD = 'w-full rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-3 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)]';
const LABEL = 'mb-1.5 block text-[14px] font-semibold text-[var(--text-primary)]';

function Failure({ error, fallback }: { error: unknown; fallback: string }) {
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
      <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)]">The change is written to the ticket&apos;s history. Once a ticket is late, its date cannot be changed here.</p>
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
