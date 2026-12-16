// Analytics -> Team -> Approvals: the response of GET /team-analytics/approvals.
// A copy of backend/src/modules/platform/work-analytics/team/team-approvals.types.ts. Change both.
// What the viewer can decide right now, read through the screens' own public methods; null shows "—".
/** review and signoff make "Tickets you can decide"; the other three "My other approvals". */
export type ApprovalKind = 'review' | 'signoff' | 'leave' | 'correction' | 'asset';

export const APPROVAL_KINDS: readonly ApprovalKind[] = ['review', 'signoff', 'leave', 'correction', 'asset'];
export const TICKET_DECISION_KINDS: readonly ApprovalKind[] = ['review', 'signoff'];
export const OTHER_APPROVAL_KINDS: readonly ApprovalKind[] = ['leave', 'correction', 'asset'];

/**
 * Who else can decide the same item:
 *  - 'hr':        leave at the HR step, any HR person, Admin or Super Admin;
 *  - 'reviewers': attendance corrections (any eligible reviewer) and ticket
 *                 reviews where the viewer is not the named approver.
 *  - null:        only the viewer (named approver, routed leave approver, asset manager).
 */
export type ApprovalShared = 'hr' | 'reviewers' | null;

export interface TeamApprovalRow {
  kind: ApprovalKind;
  /** The item's own id (ticket, leave request, correction or asset request). */
  id: string;
  /** The ticket to open, for ticket reviews, sign-offs and asset requests. */
  ticketId: string | null;
  /** Ticket number (T-…) or asset request code; null for leave and corrections. */
  number: string | null;
  /** Ticket title, asset request summary; null for leave and corrections. */
  title: string | null;
  /** Leave dates (company dates) and working days, as the leave screen gives them. */
  leave: { from: string; to: string; days: number | null; halfDay: boolean; stage: string | null } | null;
  /** Correction day (company date) and what is asked. */
  correction: { date: string; type: string } | null;
  /** The person the request is about (who did the work, raised it, or asked). */
  personId: string | null;
  person: string | null;
  department: string | null;
  shared: ApprovalShared;
  /** The stored time it reached the viewer's step; null when nothing usable is stored ("—"). */
  since: string | null;
  /** Whole days since then; null with `since`. */
  waitingDays: number | null;
}

export interface TeamApprovalsData {
  view: 'approvals';
  /** Per kind: the number the owning screen shows for this person; null when the kind is off. */
  counts: Record<ApprovalKind, number | null>;
  /** Kinds left out because their module is switched off (named in the footnote). */
  off: ApprovalKind[];
  /** Oldest first. At most ROWS_PER_KIND per kind; `counts` always has the full number. */
  rows: TeamApprovalRow[];
}
