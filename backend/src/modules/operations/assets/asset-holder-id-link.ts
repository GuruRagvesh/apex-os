/**
 * ID-only holder linking for open asset assignments.
 *
 * An open assignment (returned = false) with no userId is linked when its
 * employee code, trimmed, equals the employeeId (or the account id) of exactly
 * one non-system account. Nothing is ever linked by name: names are only
 * counted, so the owner sees what is left for HR to link by hand.
 *
 * The buckets match docs/hr-management/holder-link-dry-run.sql exactly, so the
 * script's dry run and the SQL dry run report the same numbers.
 */

export type HolderPerson = { id: string; employeeId: string | null; name: string; isSystemAccount: boolean };
export type HolderAllocation = { id: string; employeeId: string | null; employeeName: string; returned: boolean; userId: string | null };
export type HolderIdLink = { allocationId: string; userId: string };

export type HolderIdLinkCounts = {
  openAllocations: number;
  alreadyLinked: number;
  openUnlinked: number;
  byEmployeeId: number;
  byExactName: number;
  nameFitsSeveral: number;
  noMatch: number;
  idFitsSeveral: number;
};

export function planHolderIdLinks(
  allocations: HolderAllocation[],
  people: HolderPerson[],
): { links: HolderIdLink[]; counts: HolderIdLinkCounts } {
  const staff = people.filter((p) => !p.isSystemAccount);
  const open = allocations.filter((a) => !a.returned);
  const unlinked = open.filter((a) => a.userId === null);
  const counts: HolderIdLinkCounts = {
    openAllocations: open.length,
    alreadyLinked: open.length - unlinked.length,
    openUnlinked: unlinked.length,
    byEmployeeId: 0, byExactName: 0, nameFitsSeveral: 0, noMatch: 0, idFitsSeveral: 0,
  };
  const links: HolderIdLink[] = [];

  for (const a of unlinked) {
    const code = (a.employeeId ?? '').trim();
    const idHits = code ? staff.filter((p) => p.employeeId === code || p.id === code) : [];
    if (idHits.length === 1) {
      counts.byEmployeeId++;
      links.push({ allocationId: a.id, userId: idHits[0].id });
      continue;
    }
    if (idHits.length > 1) counts.idFitsSeveral++;
    const name = a.employeeName.trim().toLowerCase();
    const nameHits = name ? staff.filter((p) => p.name.trim().toLowerCase() === name).length : 0;
    if (nameHits === 1) counts.byExactName++;
    else if (nameHits > 1) counts.nameFitsSeveral++;
    else counts.noMatch++;
  }
  return { links, counts };
}
