import { api, unwrap as r } from '@apex/shared-auth';

/**
 * Personal leave entitlement, for the employee's own view.
 *
 * Company holidays and personal leave are different things and are kept apart
 * deliberately: a holiday is a date the company does not work, an entitlement
 * is days this employee may take. Calling the second "holidays available"
 * conflates them, so nothing here uses that word.
 *
 * The response interceptor in `@apex/shared-auth` already returns
 * `response.data`, so these must NOT unwrap a second `.data`.
 */

/** What GET /leave/balance returns for one leave type. */
export interface LeaveBalance {
  /** Null while no leave policy applies (setup pending): never an invented number. */
  allocation: number | null;
  approved: number;
  pending: number;
  balance: number | null;
  bucket?: 'ANNUAL' | null;
  setupStatus?: 'RESOLVED' | 'POLICY_SETUP_PENDING';
  unmeasuredRequests?: number;
  /** Where the allocation comes from: the leave policy, HR's balance sheet or an edit. */
  source?: 'POLICY' | 'SHEET' | 'MANUAL' | 'RULES';
  /** Set when HR gave the days left on a day: leave is counted from this day (the day after). */
  countedFrom?: string | null;
}

export interface CompOffCredit {
  id: string;
  earnedFromBusinessDate: string;
  earnedAt: string;
  expiresAt: string;
  status: string;
}

/**
 * The single paid-leave balance. Emergency is a submission mode and does not
 * create another balance.
 */
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "30 Nov" when HR gave the days left on a day (the day before countedFrom); null for a whole-year allocation. */
export function countedOnLabel(b: Pick<LeaveBalance, 'countedFrom'> | null | undefined): string | null {
  if (!b?.countedFrom || !/^d{4}-d{2}-d{2}$/.test(b.countedFrom)) return null;
  const d = new Date(`${b.countedFrom}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
}

export const PERSONAL_LEAVE_TYPES = ['ANNUAL'] as const;
export type PersonalLeaveType = (typeof PERSONAL_LEAVE_TYPES)[number];

export const LEAVE_TYPE_LABEL: Record<PersonalLeaveType, string> = {
  ANNUAL: 'Annual Leave',
};

export async function getMyLeaveBalance(type: PersonalLeaveType): Promise<LeaveBalance> {
  return r(api.get('/leave/balance', { params: { type } }));
}

/** A senior viewer's policy-authorized balance lookup for one team member. */
export async function getUserLeaveBalance(userId: string): Promise<LeaveBalance> {
  return r(api.get(`/leave/balance/${encodeURIComponent(userId)}`));
}

export async function getMyCompOffCredits(): Promise<CompOffCredit[]> {
  const rows = await r<CompOffCredit[]>(api.get('/leave/comp-off/me'));
  if (!Array.isArray(rows)) throw new Error('Comp Off balance unavailable.');
  return rows;
}

/**
 * Credits expiring within `days`, soonest first.
 *
 * Comp off is consumed oldest-expiry-first, so the nearest expiry is the one
 * an employee actually needs to act on.
 */
export function expiringSoon(credits: CompOffCredit[], now: Date, days = 30): CompOffCredit[] {
  const limit = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  return credits
    .filter((c) => {
      const at = new Date(c.expiresAt);
      return !Number.isNaN(at.getTime()) && at <= limit;
    })
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
}
