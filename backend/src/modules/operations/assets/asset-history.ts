import { Prisma } from '@prisma/client';

/**
 * Which assignments Inventory shows in its main list and which move to History.
 *
 * Asset records in Apex start on 1 April 2026. The main list stays short:
 *   - every asset someone still holds stays in it, however old the assignment;
 *   - a returned asset stays for 3 months after its return, then moves to History.
 * History also takes every finished assignment that started before 1 April 2026,
 * one with no return date, and one whose holder has no Apex account (people who
 * left before Apex). Nothing is deleted; History is one click away.
 */
export const ASSET_RECORDS_START = new Date('2026-04-01T00:00:00.000Z');
export const RETURNED_KEPT_MONTHS = 3;

/** What Permanent Delete leaves in employeeId (dependency-matrix SCRUBBED): the holder is no longer in Apex. */
const DELETED_LINK = '[deleted-user]';

export const historyCutoff = (now = new Date()) => {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - RETURNED_KEPT_MONTHS);
  cutoff.setUTCHours(0, 0, 0, 0);
  return cutoff;
};

export const currentAllocationsWhere = (now = new Date()): Prisma.AssetAllocationWhereInput => ({
  OR: [
    { returned: false },
    { returned: true, fromDate: { gte: ASSET_RECORDS_START }, toDate: { gte: historyCutoff(now) }, AND: [{ employeeId: { not: null } }, { employeeId: { not: DELETED_LINK } }] },
  ],
});

export const historyAllocationsWhere = (now = new Date()): Prisma.AssetAllocationWhereInput => ({
  returned: true,
  OR: [
    { fromDate: { lt: ASSET_RECORDS_START } },
    { toDate: null },
    { toDate: { lt: historyCutoff(now) } },
    { employeeId: null },
    { employeeId: DELETED_LINK },
  ],
});

type Row = { returned: boolean; fromDate: Date; toDate: Date | null; employeeId: string | null };

/** Why a finished assignment sits in History, in words HR reads; null when it belongs in the main list. */
export const historyReason = (row: Row, now = new Date()): string | null => {
  if (!row.returned) return null;
  if (!row.employeeId || row.employeeId === DELETED_LINK) return 'Holder not in Apex';
  if (row.fromDate < ASSET_RECORDS_START) return 'Before 1 April 2026';
  if (!row.toDate) return 'No return date';
  if (row.toDate < historyCutoff(now)) return `Returned over ${RETURNED_KEPT_MONTHS} months ago`;
  return null;
};
