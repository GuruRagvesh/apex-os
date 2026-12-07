// Ported unchanged from the standalone CRM (backend/src/leads/followup-logic.ts).

export const FOLLOWUP_OVERDUE_GRACE_MINUTES = 5;
export const FOLLOWUP_OVERDUE_GRACE_MS = FOLLOWUP_OVERDUE_GRACE_MINUTES * 60_000;

export function getFollowupOverdueCutoff(now: Date): Date {
  return new Date(now.getTime() - FOLLOWUP_OVERDUE_GRACE_MS);
}

/** Pending and due at least five minutes ago. */
export function isFollowupOverdue(followup: { status: string; dueAt: Date | string }, now: Date): boolean {
  if (followup.status !== 'Pending') return false;
  const due = typeof followup.dueAt === 'string' ? new Date(followup.dueAt) : followup.dueAt;
  return due <= getFollowupOverdueCutoff(now);
}
