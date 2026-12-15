import { matchAllocationUser } from './asset-allocation-user-match';

/**
 * Who holds an assignment, and how sure Apex is (owner, 14 Dec 2026).
 *
 *   CONFIRMED       AssetAllocation.userId is set: HR confirmed or set the
 *                   holder, or the ID-only backfill linked it.
 *   ID_MATCH        the employee code fits exactly one account.
 *   NAME_SUGGESTED  only the sheet name points at one clear account. HR sees
 *                   it with a Confirm action; the employee does not see it.
 *   NOT_CONFIRMED   the name fits several accounts, or none.
 *
 * Employees (My assets) see only CONFIRMED and ID_MATCH items.
 */
export type HolderState = 'CONFIRMED' | 'ID_MATCH' | 'NAME_SUGGESTED' | 'NOT_CONFIRMED';

type UserIdentity = { id: string; employeeId?: string | null; name: string };
type AllocationIdentity = { userId?: string | null; employeeId?: string | null; employeeName: string };

export function resolveHolder(allocation: AllocationIdentity, users: UserIdentity[]): { userId: string | null; state: HolderState } {
  if (allocation.userId) return { userId: allocation.userId, state: 'CONFIRMED' };
  const code = String(allocation.employeeId ?? '').trim();
  if (code) {
    const hits = users.filter((u) => u.id === code || u.employeeId === code);
    if (hits.length === 1) return { userId: hits[0].id, state: 'ID_MATCH' };
  }
  // The ID check above already failed, so whatever the shared matcher finds now comes from the name.
  const byName = matchAllocationUser({ employeeId: null, employeeName: allocation.employeeName }, users);
  return byName ? { userId: byName.id, state: 'NAME_SUGGESTED' } : { userId: null, state: 'NOT_CONFIRMED' };
}

/** What an employee may see as theirs: a confirmed holder or an exact employee-ID match. */
export const employeeSeesAsHolder = (h: { userId: string | null; state: HolderState }, userId: string) =>
  h.userId === userId && (h.state === 'CONFIRMED' || h.state === 'ID_MATCH');
