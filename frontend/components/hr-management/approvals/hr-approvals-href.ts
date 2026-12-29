// Where HR and admins decide requests: APEX WORKFORCE › HR approvals (owner, 14 Dec 2026).
export const HR_APPROVALS_HREF = '/hrms?section=hr-approvals';
export type ApprovalsView = 'attendance' | 'assets' | 'changes';
export const APPROVALS_VIEWS: ApprovalsView[] = ['attendance', 'assets', 'changes'];

/** HR approvals, opened on one list; `corrections` opens waiting attendance corrections, `request` shows one request of the list. */
export function hrApprovalsHref(view: ApprovalsView, corrections = false, request?: string): string {
  return `${HR_APPROVALS_HREF}&view=${view}${corrections ? '&kind=cor' : ''}${request ? `&request=${encodeURIComponent(request)}` : ''}`;
}
