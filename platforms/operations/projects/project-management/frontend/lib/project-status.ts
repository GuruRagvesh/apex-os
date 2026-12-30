// Project status vocabulary — owned by this component.
//
// Moved verbatim from frontend/lib/utils.ts. It was never a shared utility:
// both consumers are this component's own screens, and shared/utilities'
// own README says domain vocabulary belongs to the feature that owns it.

import type { HeroTone } from '@apex/shared-ui';

export const PROJECT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Active',
  ON_HOLD: 'On hold',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  ARCHIVED: 'Archived',
};

export const PROJECT_STATUS_COLORS: Record<string, string> = {
  ACTIVE: 'apex-status-open',
  ON_HOLD: 'apex-status-progress',
  COMPLETED: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400',
  CANCELLED: 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500',
};

const GREY = { text: 'var(--nm-grey, #646C7C)', fill: 'rgba(154,170,192,.14)', border: 'rgba(154,170,192,.6)', dot: '#9AAAC0' };
const RED = { text: 'var(--nm-red, #B54848)', fill: 'var(--nm-red-bg, #FEF6F6)', border: 'var(--nm-red-line, #F8DCDC)', dot: 'var(--nm-red, #B91C1C)' };
const YELLOW = { text: 'var(--nm-yellow, #977428)', fill: 'var(--nm-yellow-bg, #FFFCEB)', border: 'var(--nm-yellow-line, #F3E6B3)', dot: '#E6C35C' };
const GREEN = { text: 'var(--nm-green, #2E7D4F)', fill: 'rgba(108,192,139,.12)', border: 'rgba(108,192,139,.5)', dot: '#6CC08B' };
const BLUE = { text: 'var(--nm-blue, #18468B)', fill: 'var(--nm-blue-bg, #F0F7FF)', border: 'var(--nm-blue-line, rgba(24,70,139,.35))', dot: 'var(--nm-blue-dot, #18468B)' };

/**
 * Status badges and hero tiles (decision 1, 25 Nov): Active blue · On hold yellow ·
 * Completed green · Cancelled / Archived grey. AT_RISK is a hero tile only.
 */
export const PROJECT_STATUS_TONE: Record<string, HeroTone> = {
  ALL: { label: 'All', text: 'var(--apex-ink, #0A1B42)', fill: 'var(--nm-box, #FFFFFF)', border: 'var(--apex-line, #E3E7EE)', dot: 'var(--apex-ink, #0A1B42)', hint: 'Every project you can see.' },
  ACTIVE: { label: 'Active', ...BLUE, hint: 'Work is going on.' },
  ON_HOLD: { label: 'On hold', ...YELLOW, hint: 'Paused for now.' },
  COMPLETED: { label: 'Completed', ...GREEN, hint: 'Finished.' },
  CANCELLED: { label: 'Cancelled', ...GREY, hint: 'Stopped before it finished.' },
  ARCHIVED: { label: 'Archived', ...GREY, hint: 'Kept for reading; can be restored.' },
  AT_RISK: { label: 'At risk', ...RED, hint: 'Has at least one overdue ticket (projects on this page).' },
};

export function projectStatusTone(status?: string | null): HeroTone {
  return PROJECT_STATUS_TONE[status ?? ''] ?? { label: PROJECT_STATUS_LABELS[status ?? ''] ?? String(status ?? ''), ...GREY, hint: '' };
}

/** Health badges (decision 2): At risk red · Needs review yellow · Healthy green · No work grey · All done blue. */
export const PROJECT_HEALTH_TONE: Record<string, HeroTone> = {
  AT_RISK: { label: 'At risk', ...RED, hint: 'At least one ticket is overdue.' },
  NEEDS_REVIEW: { label: 'Needs review', ...YELLOW, hint: 'Tickets are waiting for review.' },
  NO_WORK: { label: 'No work', ...GREY, hint: 'No tickets linked yet.' },
  ALL_DONE: { label: 'All done', ...BLUE, hint: 'Every ticket is resolved.' },
  HEALTHY: { label: 'Healthy', ...GREEN, hint: 'Nothing overdue or waiting for review.' },
};

const isResolved = (t: any) => t.status === 'DONE' || t.status === 'CLOSED';

/** Ticket counts a project card and the details page show (rules unchanged). */
export function projectTicketCounts(tickets: any[]) {
  const total = tickets.length;
  const done = tickets.filter(isResolved).length;
  const active = tickets.filter((t: any) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length;
  const review = tickets.filter((t: any) => t.status === 'REVIEW').length;
  const overdue = tickets.filter((t: any) => {
    if (isResolved(t)) return false;
    const deadline = t.executionDueAt || t.dueDate;
    return deadline && new Date(deadline) < new Date();
  }).length;
  return { total, done, active, review, overdue };
}

/** Health rule (unchanged order): overdue → review → no tickets → 100% → healthy. */
export function projectHealthKey(c: { overdue: number; review: number; total: number }, progress: number): keyof typeof PROJECT_HEALTH_TONE {
  if (c.overdue > 0) return 'AT_RISK';
  if (c.review > 0) return 'NEEDS_REVIEW';
  if (c.total === 0) return 'NO_WORK';
  if (progress === 100) return 'ALL_DONE';
  return 'HEALTHY';
}
