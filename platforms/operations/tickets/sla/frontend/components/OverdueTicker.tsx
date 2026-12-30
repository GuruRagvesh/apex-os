'use client';

import { useState, useEffect } from 'react';
import { Clock, Ban } from 'lucide-react';
import { computeClientTimingState, computeWorkBudget, dueCountdownText, getTimingColorClasses, workBudgetBadge } from '../../shared/ticket-timing';

// ── TimingTicker ─────────────────────────────────────────────────────────────
// The canonical timing badge component.
// Shows countdown or overdue label for execution (OPEN/IN_PROGRESS) and
// review (REVIEW) timers. Updates every 60 s.
//
// Props:
//   ticket     – raw ticket object from API (must include all timing fields)
//   showLabel  – if true, prefix with "Exec:" or "Review:"
//   className  – extra Tailwind classes

interface TimingTickerProps {
  ticket: Record<string, any>;
  showLabel?: boolean;
  className?: string;
}

export function TimingTicker({ ticket, showLabel = false, className = '' }: TimingTickerProps) {
  const [now, setNow] = useState(() => Date.now());
  const state = computeClientTimingState(ticket);
  const budget = computeWorkBudget(ticket, now);

  useEffect(() => {
    // Only a running work budget changes between refetches.
    if (!budget?.running) return;
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, [budget?.running]);

  // OPEN / IN_PROGRESS with an estimate: "Time left" is the work budget
  // (estimate minus productive work), never the SLA deadline. A blocked
  // ticket keeps its frozen work budget; "blocked" only changes the state text.
  const badge = budget ? workBudgetBadge(ticket, now) : null;
  if (badge) {
    // Flat icons and DESIGN.md colours (Kanban redesign, 2026-11-25): red only when over.
    const color = badge.tone === 'over' ? 'text-[var(--nm-red,#C25555)] font-semibold' : badge.tone === 'running' ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]';
    return (
      <span className={`inline-flex items-center gap-1 text-xs font-medium ${color} ${className}`} title={badge.tooltip}>
        <Clock size={14} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
        <span>{badge.text}</span>
      </span>
    );
  }

  if (!state.countdownLabel) return null;

  // Blocked state — amber pill, no timer
  if (state.phase === 'blocked') {
    return (
      <span className={`inline-flex items-center gap-1 text-xs font-semibold text-[var(--nm-red,#8F2F2F)] ${className}`}>
        <Ban size={14} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
        <span>Blocked</span>
      </span>
    );
  }

  const colors = getTimingColorClasses(state.overdueSeverity);

  // Prefer the backend's own label (e.g. "Due date", "Execution SLA", "Review SLA") —
  // it correctly distinguishes "counting down to the due date" from "counting down an
  // execution/review SLA", which the old hardcoded Exec/Review guess collapsed into one.
  const phaseLabel =
    showLabel
      ? state.label
        ? `${state.label}: `
        : state.phase === 'review'
        ? 'Review: '
        : 'Exec: '
      : '';

  // No work budget (no estimate, or not an OPEN / IN_PROGRESS ticket): this is the
  // deadline clock, which keeps running on breaks, so it reads "Due in …", never "… left".
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-medium ${colors.text} ${className}`}
      title="Time until the due time. It keeps running during breaks; add an estimate to track work time left."
    >
      <Clock size={14} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
      <span>{phaseLabel}{showLabel ? state.countdownLabel : dueCountdownText(state)}</span>
    </span>
  );
}

// ── Backward-compatible OverdueTicker ────────────────────────────────────────
// Accepts old-style props and forwards to TimingTicker via a thin shim.
// This keeps existing import sites working without change.

interface OverdueTickerProps {
  dueAt?: string | null;
  scheduledEndAt?: string | null;
  status: string;
  className?: string;
}

export function OverdueTicker({ dueAt, scheduledEndAt, status, className = '' }: OverdueTickerProps) {
  // Build a minimal ticket-like object so computeClientTimingState can work.
  // Old callers don't have executionDueAt / reviewDueAt, so we fall back to
  // scheduledEndAt → dueAt as the execution deadline.
  const ticket = {
    status,
    executionDueAt: scheduledEndAt || dueAt || null,
    reviewDueAt: status === 'REVIEW' ? (dueAt || scheduledEndAt || null) : null,
    submittedAt: null,
  };
  return <TimingTicker ticket={ticket} className={className} />;
}
