import { api, unwrap as r } from '@apex/shared-auth';
import type { CompOffCredit, LeaveBalance, PersonalLeaveType } from './leave-balance-rules';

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
 *
 * The shapes and the expiry-window rule live in leave-balance-rules.ts and are
 * re-exported below: a pure presentation module has to reach them without
 * importing this file's authenticated client, and every existing consumer keeps
 * importing them from here.
 */

export type { CompOffCredit, LeaveBalance, PersonalLeaveType } from './leave-balance-rules';
export {
  expiringSoon,
  LEAVE_TYPE_LABEL,
  PERSONAL_LEAVE_TYPES,
} from './leave-balance-rules';

export async function getMyLeaveBalance(type: PersonalLeaveType): Promise<LeaveBalance> {
  return r(api.get('/leave/balance', { params: { type } }));
}

export async function getMyCompOffCredits(): Promise<CompOffCredit[]> {
  const rows = await r<CompOffCredit[]>(api.get('/leave/comp-off/me'));
  return Array.isArray(rows) ? rows : [];
}
