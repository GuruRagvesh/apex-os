// Where each Approvals row is decided, under the current switches. Each address
// goes through the existing retired-page rule (retiredRedirectTarget), so a row
// never opens an address that would redirect: it opens where that redirect lands.
//
//   ticket review, sign-off  /tickets/:id                       (the ticket: review / sign-off panel)
//   leave request            /leave?tab=pending                  (Leave, "Needs action": the same list)
//   attendance correction    /attendance/reviews                 (HR Management off)
//                            -> HR Management -> Attendance -> Requests (on: the page redirects there)
//   asset request            /my-assets?tab=waiting              (My assets, "Waiting for you": the same list)
//                            -> /tickets/:id                     (My assets switched off: the request's ticket panel)
import type { HrAccess } from '@/components/hr-management/hr-api';
import { HR_BASE, MY_ASSETS_HREF, retiredRedirectTarget } from '@/components/hr-management/hr-nav';
import type { TeamApprovalRow } from './team-approvals-types';

export interface ApprovalLink {
  href: string;
  label: string;
}

const NAMES: Array<[RegExp, string]> = [
  [new RegExp(`^${HR_BASE}/attendance`), 'HR Management → Attendance → Requests'],
  [new RegExp(`^${HR_BASE}`), 'HR Management'],
  [/^\/dashboard/, 'Home'],
];

/** Through the retired-page rule: the address itself, or where it would redirect, with that screen's name. */
function settled(href: string, label: string, access: HrAccess | null | undefined): ApprovalLink {
  const [path, query = ''] = href.split('?');
  const target = retiredRedirectTarget(path, query ? `?${query}` : '', access);
  if (!target) return { href, label };
  return { href: target, label: NAMES.find(([re]) => re.test(target))?.[1] ?? 'Open' };
}

export function approvalLink(row: TeamApprovalRow, access: HrAccess | null | undefined): ApprovalLink | null {
  switch (row.kind) {
    case 'review':
    case 'signoff':
      return row.ticketId ? settled(`/tickets/${encodeURIComponent(row.ticketId)}`, 'Open ticket', access) : null;
    case 'leave':
      return settled('/leave?tab=pending', 'Leave', access);
    case 'correction':
      return settled('/attendance/reviews', 'Attendance reviews', access);
    case 'asset':
      if (access?.selfService?.myAssets) return settled(`${MY_ASSETS_HREF}?tab=waiting`, 'Request to HR', access);
      return row.ticketId ? settled(`/tickets/${encodeURIComponent(row.ticketId)}`, 'Open ticket', access) : null;
  }
}
