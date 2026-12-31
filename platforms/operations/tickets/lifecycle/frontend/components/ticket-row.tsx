'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { TicketStatus, TicketPriority, TicketTag, meetingTicketStatus, ticketStatusLabel, ticketTypeLabel } from '@apex/shared-ui';
import { cn, getInitials, formatRelativeTime } from '@apex/shared-utilities';
import {
  computeClientTimingState,
  computeWorkBudget,
  dueCountdownText,
  workBudgetBadge,
} from '@apex/operations-tickets-sla';
import { Clock, Copy, CalendarClock, MessageSquare } from 'lucide-react';
import toast from 'react-hot-toast';

// Request Type (Task / Query / Help) replaces the old internal Category in the UI.
const requestTypeLabel = (type?: string | null) => ticketTypeLabel(type) || 'Task';

/** DESIGN.md overdue text colour. */
const OVERDUE_RED = 'var(--nm-red, #C25555)';

interface TicketRowProps {
  ticket: any;
  compact?: boolean;
  onStatusChange?: (id: string, status: string) => void;
  href?: string;
}

/*
 * Table layout. Each row (and the header) is its own inline-size container, so
 * the six columns appear only when the row itself is wide enough (the tickets
 * list on a desktop) and the row stacks everywhere narrower (phones, tablets,
 * the project page's side-by-side column). Nothing overlaps or gets cut.
 * Columns: Ticket · Type · Priority · Status · Assignee · Due.
 */
const ROW_LAYOUT =
  'flex flex-wrap items-center gap-x-3 gap-y-2 '
  + '[@container(min-width:880px)]:grid [@container(min-width:880px)]:grid-cols-[minmax(0,2.9fr)_minmax(64px,0.7fr)_minmax(84px,0.8fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(96px,1fr)] [@container(min-width:880px)]:gap-x-4';
const HEAD_LAYOUT =
  'hidden [@container(min-width:880px)]:grid [@container(min-width:880px)]:grid-cols-[minmax(0,2.9fr)_minmax(64px,0.7fr)_minmax(84px,0.8fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(96px,1fr)] [@container(min-width:880px)]:gap-x-4';

/** Column captions for a list of full TicketRows. Hidden wherever the rows stack. */
export function TicketTableHeader() {
  return (
    <div className="[container-type:inline-size]">
      <div
        className={cn(HEAD_LAYOUT, 'rounded-t-[14px] border-b border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-3 py-2.5 text-[12px] font-bold uppercase leading-4 tracking-[0.06em] text-[var(--text-secondary)]')}
      >
        <div>Ticket</div>
        <div>Type</div>
        <div>Priority</div>
        <div>Status</div>
        <div>Assignee</div>
        <div>Due</div>
      </div>
    </div>
  );
}

function CopyId({ ticketId, className }: { ticketId: string; className?: string }) {
  const handleCopy = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    navigator.clipboard.writeText(ticketId).then(() => {
      toast.success(`Copied ${ticketId}`, { duration: 2000 });
    });
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn('group inline-flex items-center gap-1 text-[12px] leading-4 text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]', className)}
      title="Copy ticket ID"
    >
      {ticketId}
      <Copy size={12} strokeWidth={1.8} className="opacity-60 transition-opacity group-hover:opacity-100" aria-hidden="true" />
    </button>
  );
}

/**
 * Due column: everything the row used to show about time, in one place — the
 * work-budget "Time left" or the due countdown (what TimingTicker shows), the
 * Overdue flag and the SLA percentage (the old bar under the title). Same data,
 * same rules; overdue is the DESIGN.md red, everything else secondary text.
 */
function DueCell({ ticket, isDone }: { ticket: any; isDone: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  const state = computeClientTimingState(ticket);
  const budget = computeWorkBudget(ticket, now);

  useEffect(() => {
    // Only a running work budget changes between refetches.
    if (!budget?.running) return;
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, [budget?.running]);

  const badge = budget ? workBudgetBadge(ticket, now) : null;
  let text: string | null = null;
  let tooltip: string | undefined;
  let late = false;
  if (badge) {
    text = badge.text;
    tooltip = badge.tooltip;
    late = badge.tone === 'over';
  } else if (state.countdownLabel) {
    if (state.phase === 'blocked') {
      text = 'Blocked';
    } else {
      text = dueCountdownText(state);
      late = state.isOverdue || state.reviewLate;
      tooltip = 'Time until the due time. It keeps running during breaks; add an estimate to track work time left.';
    }
  }

  const flaggedOverdue = !!ticket.isOverdue;
  const sla = !isDone && typeof ticket.slaPercent === 'number' ? Math.min(ticket.slaPercent, 100) : null;
  const slaLate = sla !== null && flaggedOverdue;

  if (!text && !flaggedOverdue && sla === null) return null;

  return (
    <div className="flex min-w-0 flex-col gap-0.5 text-[12px] leading-4">
      {flaggedOverdue && !late && (
        <span className="inline-flex items-center gap-1 font-semibold" style={{ color: OVERDUE_RED }}>
          <Clock size={14} strokeWidth={1.8} aria-hidden="true" />
          Overdue
        </span>
      )}
      {text && (
        <span
          className={cn('inline-flex items-center gap-1 break-words', late ? 'font-semibold' : 'text-[var(--text-secondary)]')}
          style={late ? { color: OVERDUE_RED } : undefined}
          title={tooltip}
        >
          {late && <Clock size={14} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />}
          <span className="min-w-0">{text}</span>
        </span>
      )}
      {sla !== null && (
        <span
          className={cn(slaLate ? 'font-semibold' : 'text-[var(--text-secondary)]')}
          style={slaLate ? { color: OVERDUE_RED } : undefined}
          title={`SLA: ${sla}%`}
        >
          SLA {sla}%
        </span>
      )}
    </div>
  );
}

function Assignee({ ticket }: { ticket: any }) {
  return ticket.assignedTo ? (
    <span className="flex min-w-0 items-center gap-2" title={ticket.assignedTo.name}>
      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[12px] font-bold text-white">
        {getInitials(ticket.assignedTo.name)}
      </span>
      <span className="min-w-0 break-words text-[14px] leading-5 text-[var(--text-primary)]">{ticket.assignedTo.name}</span>
    </span>
  ) : (
    <span className="flex min-w-0 items-center gap-2" title="Unassigned">
      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--bg-tertiary)] text-[12px] font-bold text-[var(--text-secondary)]">?</span>
      <span className="text-[14px] leading-5 text-[var(--text-secondary)]">Unassigned</span>
    </span>
  );
}

export function TicketRow({ ticket, compact, onStatusChange: _onStatusChange, href }: TicketRowProps) {
  const isDone = ticket.status === 'DONE' || ticket.status === 'CLOSED';
  const ticketHref = href ?? `/tickets/${ticket.id}`;
  const blocked = !!ticket.isBlocked || ticket.timing?.timerType === 'blocked';

  if (compact) {
    return (
      <Link href={ticketHref} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-tertiary)]">
        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex flex-wrap items-center gap-2">
            <CopyId ticketId={ticket.ticketId} />
            <TicketTag>{requestTypeLabel(ticket.type)}</TicketTag>
            {ticket.isOverdue && (
              <span className="inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: OVERDUE_RED }}>
                <Clock size={12} strokeWidth={1.8} aria-hidden="true" />
                Overdue
              </span>
            )}
          </div>
          <p className="break-words text-[14px] font-semibold leading-5 text-[var(--text-primary)]">{ticket.title}</p>
        </div>
        <div className="flex flex-shrink-0 flex-wrap items-center justify-end gap-2">
          <TicketPriority priority={ticket.priority} />
          <TicketStatus status={meetingTicketStatus((ticket as any).meeting) ?? ticket.status} />
        </div>
      </Link>
    );
  }

  return (
    <Link
      href={ticketHref}
      className="block border-b border-[var(--border-primary)] transition-colors [container-type:inline-size] last:border-0 hover:bg-[var(--bg-tertiary)]"
    >
      <div className={cn(ROW_LAYOUT, 'px-3 py-3')}>
        {/* Ticket */}
        <div className="min-w-0 basis-full [@container(min-width:880px)]:basis-auto">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <CopyId ticketId={ticket.ticketId} />
            {ticket.project && (
              <span className="text-[12px] leading-4 text-[var(--text-secondary)]">· Project: {ticket.project.projectId}</span>
            )}
          </div>
          <p className="mt-0.5 break-words text-[14px] font-semibold leading-5 text-[var(--text-primary)]">{ticket.title}</p>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12px] leading-4 text-[var(--text-secondary)]">
            {ticket.createdBy && <span>By {ticket.createdBy.name}</span>}
            {ticket.department && (
              <>
                <span aria-hidden="true">·</span>
                <span>{ticket.department.name}</span>
              </>
            )}
            {ticket.updatedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>Updated {formatRelativeTime(ticket.updatedAt)}</span>
              </>
            )}
          </div>

          {/* Latest comment preview */}
          {ticket.comments?.[0] && (
            <p className="mt-1 flex min-w-0 items-start gap-1 break-words text-[12px] leading-4 text-[var(--text-secondary)]">
              <MessageSquare size={12} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                <span className="font-semibold text-[var(--text-primary)]">{ticket.comments[0].author?.name}:</span> &ldquo;{ticket.comments[0].content}&rdquo;
              </span>
            </p>
          )}

          {ticket.scheduledStartAt && ticket.scheduledEndAt && (
            <p className="mt-1 inline-flex items-center gap-1 text-[12px] leading-4 text-[var(--text-secondary)]">
              <CalendarClock size={12} strokeWidth={1.8} aria-hidden="true" />
              {new Date(ticket.scheduledStartAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} → {new Date(ticket.scheduledEndAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </p>
          )}
        </div>

        {/* Type — Request Type + Task Type */}
        <div className="flex min-w-0 flex-col items-start gap-1">
          <TicketTag>{requestTypeLabel(ticket.type)}</TicketTag>
          {ticket.taskType?.name && (
            <span className="break-words text-[12px] leading-4 text-[var(--text-secondary)]" title={ticket.taskType.name}>
              {ticket.taskType.name}
            </span>
          )}
        </div>

        {/* Priority */}
        <div className="min-w-0">
          <TicketPriority priority={ticket.priority} />
        </div>

        {/* Status — dot + word */}
        <div className="min-w-0" title={blocked && ticket.status ? `${ticketStatusLabel(ticket.status)} · blocked` : undefined}>
          <TicketStatus status={meetingTicketStatus((ticket as any).meeting) ?? ticket.status} blocked={blocked} className="!whitespace-normal" />
        </div>

        {/* Assignee */}
        <div className="flex min-w-0 items-center gap-2">
          <Assignee ticket={ticket} />
          {(ticket.estimatedMinutes || ticket.estimatedTime) && (
            <span className="hidden shrink-0 items-center gap-1 text-[12px] text-[var(--text-secondary)] xl:flex">
              <Clock size={12} strokeWidth={1.8} aria-hidden="true" />
              {ticket.estimatedMinutes ? `${ticket.estimatedMinutes}m` : `${ticket.estimatedTime}h`}
            </span>
          )}
        </div>

        {/* Due */}
        <div className="min-w-0">
          <DueCell ticket={ticket} isDone={isDone} />
        </div>
      </div>
    </Link>
  );
}
