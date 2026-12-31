import { safeReturnPath } from './return-path';

/**
 * Back on an asset form (/asset-forms/:id) returns to the page it was opened from (owner, 29 Dec 2026):
 * HR approvals, a view of the Assets page, a ticket or Request to HR, with its filters.
 * Every link to a form calls rememberAssetFormOrigin on click. Opened from an email or an alert,
 * there is nothing to return to, so Back goes to the list the form belongs to.
 */
const KEY = 'apex:asset-form-origin';

export type BackTarget = { label: string; href: string };

/** The place's name on the Back button, or null for a page forms are not opened from. */
export function assetFormOriginLabel(href: string): string | null {
  const path = href.split(/[?#]/)[0];
  if (path === '/hrms') return 'HR approvals';
  if (path === '/analytics/hr/assets') return href.endsWith('#requests') ? 'Asset forms' : 'Assets';
  if (path.startsWith('/tickets/')) return 'ticket';
  if (path === '/my-assets') return 'Request to HR';
  return null;
}

/** Call when a link to a form is clicked: keeps the page it was clicked on (this tab only). */
export function rememberAssetFormOrigin(formId: string) {
  try {
    const { pathname, search, hash } = window.location;
    window.sessionStorage.setItem(KEY, JSON.stringify({ formId, href: `${pathname}${search}${hash}` }));
  } catch { /* storage blocked: Back uses the form's own list */ }
}

/** Where Back on this form goes. */
export function assetFormBack(formId: string, canManage: boolean): BackTarget {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as { formId?: string; href?: string } | null;
    const href = saved?.formId === formId ? safeReturnPath(saved.href) : null;
    const label = href ? assetFormOriginLabel(href) : null;
    // HR's own pages are only for people who manage forms (someone else may sign in on the same tab).
    if (href && label && (canManage || label === 'ticket' || label === 'Request to HR')) return { label, href };
  } catch { /* unreadable: use the form's own list */ }
  return canManage ? { label: 'Asset forms', href: '/analytics/hr/assets#requests' } : { label: 'Request to HR', href: '/asset-forms' };
}
