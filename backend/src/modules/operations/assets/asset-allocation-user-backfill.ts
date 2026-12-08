import { allocationNameScore, matchAllocationUser } from './asset-allocation-user-match';

type BackfillUser = { id: string; employeeId?: string | null; name: string; email?: string | null };
type BackfillAllocation = { id: string; userId: string | null; employeeId: string | null; employeeName: string; returned: boolean };
export type BackfillCount = { all: number; open: number; returned: number };
export type AllocationUserBackfillPlan = {
  total: BackfillCount;
  alreadyLinked: BackfillCount;
  byId: BackfillCount;
  byName: BackfillCount;
  ambiguousName: BackfillCount;
  noMatch: BackfillCount;
  wouldLink: BackfillCount;
};

const empty = (): BackfillCount => ({ all: 0, open: 0, returned: 0 });
const add = (count: BackfillCount, returned: boolean) => {
  count.all += 1;
  if (returned) count.returned += 1;
  else count.open += 1;
};

/**
 * Plans the AssetAllocation.userId backfill without writing anything. It uses
 * the same matcher the app uses today (matchAllocationUser), so the counts say
 * exactly what the stored link would change. Only counts come out: no ids,
 * names or emails.
 */
export function planAllocationUserBackfill(allocations: BackfillAllocation[], users: BackfillUser[]): AllocationUserBackfillPlan {
  const plan: AllocationUserBackfillPlan = {
    total: empty(), alreadyLinked: empty(), byId: empty(), byName: empty(), ambiguousName: empty(), noMatch: empty(), wouldLink: empty(),
  };
  for (const allocation of allocations) {
    add(plan.total, allocation.returned);
    if (allocation.userId) {
      add(plan.alreadyLinked, allocation.returned);
      continue;
    }
    const code = String(allocation.employeeId ?? '').trim();
    const idMatches = code ? users.filter(user => user.id === code || user.employeeId === code) : [];
    if (idMatches.length === 1) {
      add(plan.byId, allocation.returned);
      add(plan.wouldLink, allocation.returned);
      continue;
    }
    if (matchAllocationUser(allocation, users)) {
      add(plan.byName, allocation.returned);
      add(plan.wouldLink, allocation.returned);
      continue;
    }
    const anyCandidate = users.some(user => allocationNameScore(allocation.employeeName, user.name) >= 75);
    add(anyCandidate ? plan.ambiguousName : plan.noMatch, allocation.returned);
  }
  return plan;
}
