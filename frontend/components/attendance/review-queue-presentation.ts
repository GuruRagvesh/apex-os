/**
 * Pure presentation rules for the unified review queue.
 *
 * Employee requests and system alerts share one table component but are not
 * the same thing: a request has a requester and is approved or rejected; a
 * system alert has an affected employee and is marked reviewed or dismissed.
 * Every label that differs between the two is decided here, from `origin`,
 * never from guessing at the request type in the markup.
 *
 * No imports, so scripts/frontend/verify-review-queue-system-alerts.mjs can
 * run these rules directly.
 */

export type QueueOrigin = 'USER' | 'SYSTEM';
export type QueueStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface PresentableItem {
  requestType: string;
  origin?: QueueOrigin;
  status: QueueStatus;
  requestDate: string;
  employee: { name: string } | null;
  affectedEmployee?: { name: string } | null;
  details: Record<string, unknown>;
}

/** The Type filter value that switches the queue to system alerts. */
export const SYSTEM_REQUESTS_FILTER = 'SYSTEM_REQUESTS';
export const SYSTEM_REQUESTS_LABEL = 'System Requests';

/**
 * Ordinary request types offered under the Type filter. Punch evidence is not
 * one of them: those alerts are reached only through System Requests.
 */
export const USER_REQUEST_TYPES: ReadonlyArray<readonly [string, string]> = [
  ['ATTENDANCE_CORRECTION', 'Attendance Correction'],
  ['LEAVE_REQUEST', 'Leave Request'],
  ['DEPARTMENT_ROLE_TRANSFER', 'Department/Role Transfer'],
  ['RETENTION_RULE_PROPOSAL', 'Retention Rule Proposal'],
  ['LEGAL_HOLD_REQUEST', 'Legal Hold Request'],
  ['FNF_ADJUSTMENT_REQUEST', 'F&F Adjustment Request'],
  ['SALES_CRM_ACCESS_REQUEST', 'Sales CRM Access Request'],
];

/** Which list the server is asked for. Anything but System Requests is the default list. */
export function queueOrigin(typeFilter: string): 'default' | 'system' {
  return typeFilter === SYSTEM_REQUESTS_FILTER ? 'system' : 'default';
}

export function isSystemItem(item: Pick<PresentableItem, 'origin'>): boolean {
  return item.origin === 'SYSTEM';
}

/** The person a row is about: the requester's employee, or the affected employee of an alert. */
export function subjectName(item: PresentableItem): string {
  if (isSystemItem(item)) return item.affectedEmployee?.name ?? 'Unknown employee';
  return item.employee?.name ?? 'Company request';
}

export function statusLabel(item: Pick<PresentableItem, 'origin' | 'status'>): string {
  if (isSystemItem(item)) return item.status === 'PENDING' ? 'Needs Review' : item.status === 'APPROVED' ? 'Reviewed' : 'Dismissed';
  return item.status === 'PENDING' ? 'Pending' : item.status === 'APPROVED' ? 'Approved' : 'Rejected';
}

export function statusOptions(system: boolean): Array<[QueueStatus, string]> {
  return system
    ? [['PENDING', 'Needs Review'], ['APPROVED', 'Reviewed'], ['REJECTED', 'Dismissed']]
    : [['PENDING', 'Pending'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected']];
}

export const ACTION_LABELS = {
  USER: { approve: 'Approve', reject: 'Reject' },
  SYSTEM: { approve: 'Mark Reviewed', reject: 'Dismiss with Reason' },
} as const;

export function actionLabels(item: Pick<PresentableItem, 'origin'>) {
  return isSystemItem(item) ? ACTION_LABELS.SYSTEM : ACTION_LABELS.USER;
}

/** Column headings. A system alert never has a Name/Requester column. */
export const USER_COLUMNS = ['Employee ID', 'Name', 'Date', 'Type', 'Reason / Request details', 'Status'] as const;
export const SYSTEM_COLUMNS = ['Source', 'Affected Employee', 'Alert', 'Business Date', 'Punch Type', 'Status'] as const;

export function punchTypeLabel(value: unknown): string {
  const one = (v: unknown) => (v === 'PUNCH_IN' ? 'Punch In' : v === 'PUNCH_OUT' ? 'Punch Out' : String(v ?? ''));
  if (Array.isArray(value)) return value.map(one).join(' + ') || '—';
  return value ? one(value) : '—';
}

export interface QueueFilters {
  date: string;
  name: string;
  type: string;
  status: QueueStatus | '';
}

export const DEFAULT_FILTERS: QueueFilters = { date: '', name: '', type: '', status: 'PENDING' };

/**
 * The client-side filters, applied to whichever list the server returned. The
 * server already split system alerts from requests, so the Type filter only
 * narrows ordinary requests; the name search reads the affected employee for
 * an alert.
 */
export function filterQueueItems<T extends PresentableItem>(items: T[], filters: QueueFilters): T[] {
  const needle = filters.name.trim().toLowerCase();
  const system = queueOrigin(filters.type) === 'system';
  return items.filter((item) => {
    if (system !== isSystemItem(item)) return false;
    const day = system ? String(item.details.businessDate ?? item.requestDate).slice(0, 10) : item.requestDate.slice(0, 10);
    if (filters.date && day !== filters.date) return false;
    if (needle && !subjectName(item).toLowerCase().includes(needle)) return false;
    if (!system && filters.type && item.requestType !== filters.type) return false;
    if (filters.status && item.status !== filters.status) return false;
    return true;
  });
}

/**
 * The day a request is about, as yyyy-MM-dd, distinct from the day it was
 * raised: the corrected day of an attendance correction, the first leave day,
 * a transfer's effective date. Null for requests not tied to a day.
 */
export function requestForDate(item: Pick<PresentableItem, 'details'>): string | null {
  for (const key of ['businessDate', 'startDate', 'effectiveOn']) {
    const value = item.details[key];
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  }
  return null;
}

/** The last day of a multi-day request (leave), when it differs from the first. */
export function requestForEndDate(item: Pick<PresentableItem, 'details'>): string | null {
  const start = requestForDate(item);
  const end = item.details.endDate;
  return typeof end === 'string' && /^\d{4}-\d{2}-\d{2}/.test(end) && end.slice(0, 10) !== start ? end.slice(0, 10) : null;
}

export type DateSort = 'none' | 'asc' | 'desc';

/** Sorts by the day the request is for; requests without a day stay last, in server order. */
export function sortByRequestForDate<T extends Pick<PresentableItem, 'details'>>(items: T[], sort: DateSort): T[] {
  if (sort === 'none') return items;
  const dir = sort === 'asc' ? 1 : -1;
  return items
    .map((item, index) => ({ item, index, day: requestForDate(item) }))
    .sort((a, b) => {
      if (a.day && b.day && a.day !== b.day) return a.day < b.day ? -dir : dir;
      if (!a.day !== !b.day) return a.day ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

export function nextDateSort(sort: DateSort): DateSort {
  return sort === 'asc' ? 'desc' : 'asc';
}

/**
 * Which queue opens first. HR and Admin (anyone who can see the company queue)
 * start on All pending; a ?scope= in the address still wins.
 */
export function defaultQueueScope(requested: 'team' | 'company' | null, canViewCompany: boolean): 'team' | 'company' {
  if (requested === 'company') return canViewCompany ? 'company' : 'team';
  if (requested === 'team') return 'team';
  return canViewCompany ? 'company' : 'team';
}

/** How many filters differ from the default queue, for the badge on the filter button. */
export function activeFilterCount(filters: QueueFilters): number {
  return [filters.name.trim(), filters.type, filters.status].filter(Boolean).length;
}

/**
 * The server refuses a correction approval with this code (409) when the day
 * cannot be made official: the employee's attendance setup is incomplete for
 * it, or they were not employed or are exempt. The request stays pending.
 */
export const ATTENDANCE_NOT_OFFICIAL = 'ATTENDANCE_NOT_OFFICIAL';

/** True for that refusal, whether the client rejected with its own Error or an axios error. */
export function isNotOfficialRefusal(error: unknown): boolean {
  const e = error as { code?: unknown; response?: { data?: { code?: unknown } } } | null;
  return e?.code === ATTENDANCE_NOT_OFFICIAL || e?.response?.data?.code === ATTENDANCE_NOT_OFFICIAL;
}

/** What a reviewer reads in the decision dialog after that refusal. */
export function notOfficialText(employee?: string | null, date?: string | null): string {
  const whose = employee ? `${employee}'s` : "this employee's";
  return `This day can't be decided yet: ${whose} attendance setup is incomplete for ${date || 'that day'}, or they weren't employed or are exempt. Fix the setup, then decide again.`;
}
