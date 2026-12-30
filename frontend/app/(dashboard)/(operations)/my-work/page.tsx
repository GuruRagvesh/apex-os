'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Trash2 } from 'lucide-react';
import { myWorkApi, type MyWorkBox, type MyWorkDue, type MyWorkTicket } from '@apex/operations-tickets-lifecycle/api';
import { useAuthStore } from '@apex/core-identity';
import { peopleBtn, TicketPriority, TicketsHero, TicketStatus, TicketTag, type HeroTone } from '@apex/shared-ui';
import { DropDialog, PlanDateDialog } from '@/components/my-work/my-work-dialogs';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { useSocket } from '@/hooks/useSocket';
import { formatCompanyDate } from '@/lib/company-date';
import styles from '../tickets/tickets-list.module.css';

const SHOWN = 6;
const QUIET = { text: '#646C7C', fill: 'rgba(154,170,192,.14)', border: 'rgba(154,170,192,.6)', dot: '#9AAAC0' };
const RED = { text: '#B54848', fill: '#FEF6F6', border: '#F8DCDC', dot: '#B91C1C' };
const TONES: Record<string, HeroTone> = {
  LATE: { ...RED, label: 'Late', hint: 'Past the due date and still open. Blocked tickets count too.' },
  STALE: { ...RED, label: 'Stale', hint: 'Late, and nothing has happened on it for 30 days or more.' },
  WEEK: { ...QUIET, label: 'Due this week', short: 'This week', hint: 'Due by Sunday and not late yet.' },
  NO_DATE: { ...QUIET, label: 'No due date', short: 'No date', hint: 'Open tickets without a due date. They are not counted as late.' },
};

const BOXES: Array<{ key: Exclude<MyWorkBox, 'WAITING'>; title: string; about: string; empty: string }> = [
  { key: 'DO_NOW', title: 'Do now', about: 'Important, and late or due within 2 working days.', empty: 'Nothing needs you right now.' },
  { key: 'PLAN', title: 'Plan it', about: 'Important, with time left. Give each one a date you can keep.', empty: 'Nothing to plan.' },
  { key: 'HAND_OVER', title: 'Hand over', about: 'Late or due soon, but not important.', empty: 'Nothing to hand over.' },
  { key: 'DROP', title: 'Drop', about: 'Not important and not due soon. Is it still needed?', empty: 'Nothing to drop.' },
];

const dayText = (day: string, today: string) => formatCompanyDate(new Date(`${day}T06:30:00.000Z`), day.slice(0, 4) === today.slice(0, 4) ? 'd MMM' : 'd MMM yyyy');

function DueText({ due, today }: { due: MyWorkDue; today: string }) {
  if (due.state === 'NO_DUE_DATE' || !due.dueDay) return <span>No due date</span>;
  const day = dayText(due.dueDay, today);
  if (due.state === 'LATE' || due.state === 'STALE') {
    return <span className="font-semibold" style={{ color: '#C25555' }}>{due.state === 'LATE' ? 'Late' : 'Stale'}, was due {day}</span>;
  }
  return <span>{due.dueDay === today ? 'Due today' : `Due ${day}`}</span>;
}

type RowTicket = Pick<MyWorkTicket, 'id' | 'ticketId' | 'title' | 'priority' | 'project' | 'due'> & { status?: string; reworkCount?: number };

function Row({ ticket, today, note, action }: { ticket: RowTicket; today: string; note?: ReactNode; action?: ReactNode }) {
  return (
    <li className="flex items-start gap-3 max-sm:flex-col border-t border-[var(--border-primary)] py-3 first:border-t-0">
      <div className="min-w-0 flex-1 max-sm:w-full">
        <Link href={`/tickets/${ticket.id}`} className="block text-[14px] font-semibold leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere] hover:text-[var(--accent-text)] hover:underline">{ticket.title}</Link>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] leading-4 text-[var(--text-secondary)]">
          <span>{ticket.ticketId}</span>
          <DueText due={ticket.due} today={today} />
          {note}
          <TicketPriority priority={ticket.priority} />
          {ticket.status && ticket.status !== 'OPEN' && <TicketStatus status={ticket.status} className="!text-[12px]" />}
          {ticket.due.blocked && <span className="inline-flex h-6 items-center rounded-full bg-[#FEF6F6] px-2.5 font-semibold text-[#8F2F2F]">Blocked</span>}
          {(ticket.reworkCount ?? 0) > 0 && <TicketTag>Sent back</TicketTag>}
          {ticket.project && <span className="[overflow-wrap:anywhere]">{ticket.project.name}</span>}
        </div>
      </div>
      {action}
    </li>
  );
}

function Panel({ id, title, count, about, empty, children }: { id: string; title: string; count: number; about: ReactNode; empty: string; children: ReactNode[] }) {
  const [all, setAll] = useState(false);
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-5 max-sm:p-4">
      <h2 id={id} className="m-0 flex items-baseline justify-between gap-3 text-[16px] font-bold leading-6 text-[var(--text-primary)]">
        {title}<span className="text-[20px] tabular-nums text-[var(--accent-text)]">{count}</span>
      </h2>
      <p className="m-0 mt-0.5 text-[14px] leading-5 text-[var(--text-secondary)]">{about}</p>
      {children.length === 0
        ? <p className="m-0 mt-4 text-[14px] text-[var(--text-secondary)]">{empty}</p>
        : <ul className="m-0 mt-2 list-none p-0">{all ? children : children.slice(0, SHOWN)}</ul>}
      {children.length > SHOWN && (
        <button type="button" className={`${peopleBtn.outline} ${peopleBtn.small} mt-2`} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${children.length}`}</button>
      )}
    </section>
  );
}

/** Owner and admins: one company figure. Tickets, longest wait first; people are never ranked. */
function CompanyStale({ today }: { today: string }) {
  const department = useActiveViewDepartmentName();
  const { data, isError } = useQuery({ queryKey: ['tickets', 'my-work', 'company-stale', department], queryFn: myWorkApi.companyStale });
  if (isError) return <p role="alert" className="m-0 text-[14px] text-[var(--text-primary)]">The company figure could not be loaded.</p>;
  if (!data) return null;
  return (
    <Panel id="mw-company" title={`Important work planned for over ${data.limitDays} days`} count={data.count} empty="No important ticket has waited that long."
      about={`${department ?? 'Whole company'}. Counted from the day the ticket was created, sent back, raised in priority or given a new date, whichever is latest.`}>
      {data.tickets.map((t) => <Row key={t.id} ticket={t} today={today} note={<span>{t.waitingDays} days · {t.assignee?.name ?? '—'}</span>} />)}
    </Panel>
  );
}

export default function MyWorkPage() {
  const qc = useQueryClient();
  const userRole = useAuthStore((s) => s.user)?.role as string | { name?: string } | undefined;
  const role = typeof userRole === 'string' ? userRole : userRole?.name ?? '';
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const canReassign = isAdmin || role === 'MANAGER' || role === 'TEAM_LEAD';
  const [dialog, setDialog] = useState<{ kind: 'date' | 'drop'; ticket: MyWorkTicket } | null>(null);
  const { data, isError, refetch } = useQuery({ queryKey: ['tickets', 'my-work'], queryFn: myWorkApi.mine });

  const refresh = () => { qc.invalidateQueries({ queryKey: ['tickets'] }); };
  useSocket({ onTicketCreated: refresh, onTicketStatusChanged: refresh });
  const close = () => setDialog(null);
  const done = () => { close(); refresh(); };

  const action = (key: MyWorkBox, ticket: MyWorkTicket) => {
    if (key === 'PLAN') {
      const label = ticket.due.dueDay ? 'Change date' : 'Set date';
      return <button type="button" aria-label={`${label} of ${ticket.ticketId}`} className={`${peopleBtn.outline} ${peopleBtn.small}`} onClick={() => setDialog({ kind: 'date', ticket })}><CalendarDays size={14} aria-hidden="true" />{label}</button>;
    }
    if (key === 'DROP' && ticket.canDrop) {
      return <button type="button" aria-label={`Drop ${ticket.ticketId}`} className={`${peopleBtn.softDanger} ${peopleBtn.small}`} onClick={() => setDialog({ kind: 'drop', ticket })}><Trash2 size={14} aria-hidden="true" />Drop</button>;
    }
    return null;
  };
  const help: Partial<Record<MyWorkBox, string>> = {
    HAND_OVER: canReassign ? ' Open a ticket to give it to someone else.' : ' Ask your team lead to give these to someone else.',
    DROP: data?.boxes.DROP.some((t) => !t.canDrop) ? ' Where there is no Drop button, ask the person who gave you the ticket.' : '',
  };

  return (
    <div className={`apex-tickets apex-green-section ${styles.root} space-y-5`}>
      <TicketsHero title="My work" tones={TONES} kpiColumns={4} kpiLabel="My open tickets by due date" kpis={[
        { key: 'LATE', count: data?.counts.late }, { key: 'STALE', count: data?.counts.stale },
        { key: 'WEEK', count: data?.counts.dueThisWeek }, { key: 'NO_DATE', count: data?.counts.noDueDate },
      ]} />

      {isError && (
        <p role="alert" className="m-0 text-[14px] text-[var(--text-primary)]">
          Your work could not be loaded. <button type="button" className="font-semibold text-[var(--accent-text)] underline" onClick={() => refetch()}>Try again</button>
        </p>
      )}
      {!data && !isError && <p role="status" className="m-0 text-[14px] text-[var(--text-secondary)]">Loading your work…</p>}

      {data && (
        <>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            {BOXES.map((b) => (
              <Panel key={b.key} id={`mw-${b.key}`} title={b.title} count={data.boxes[b.key].length} about={`${b.about}${help[b.key] ?? ''}`} empty={b.empty}>
                {data.boxes[b.key].map((t) => <Row key={t.id} ticket={t} today={data.today} action={action(b.key, t)} />)}
              </Panel>
            ))}
          </div>
          <Panel id="mw-waiting" title="Waiting on others" count={data.boxes.WAITING.length} about="Submitted for review or waiting for approval. Nothing for you to do yet." empty="Nothing is waiting on someone else.">
            {data.boxes.WAITING.map((t) => <Row key={t.id} ticket={t} today={data.today} />)}
          </Panel>
          {isAdmin && <CompanyStale today={data.today} />}
        </>
      )}

      {dialog?.kind === 'date' && data && <PlanDateDialog ticket={dialog.ticket} today={data.today} onDone={done} onClose={close} />}
      {dialog?.kind === 'drop' && <DropDialog ticket={dialog.ticket} onDone={done} onClose={close} />}
    </div>
  );
}
