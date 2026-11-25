/**
 * Sales CRM membership readiness check. STRICTLY READ ONLY. Run it after seeding or onboarding users and after the
 * reconciliation to confirm the allowlist can actually be administered.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-membership-readiness.ts
 *
 * Exit code 1 with "NOT READY" when there is no ACTIVE member who is an active, non-system ADMIN or SUPER_ADMIN, or when the
 * membership table is missing. Entitlement stays fail-closed in every one of those cases. Local databases only, unless the same
 * separate read-only approval variable as the dry run is supplied; it prints no credentials or connection details.
 */
import { PrismaClient } from '@prisma/client';
import { hostOf, isLoopback } from './sales-crm-membership-dry-run';

export interface Readiness { membershipTable: boolean; activeMembers: number; activeAdministrators: number; ready: boolean }

export async function readiness(prisma: PrismaClient): Promise<Readiness> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const exists = await tx.$queryRawUnsafe<Array<{ exists: boolean }>>(`SELECT to_regclass('sales_crm_members') IS NOT NULL AS exists`);
    if (!exists[0]?.exists) return { membershipTable: false, activeMembers: 0, activeAdministrators: 0, ready: false };
    const rows = await tx.$queryRawUnsafe<Array<{ members: number; admins: number }>>(`
      SELECT count(*)::int AS members,
             count(*) FILTER (WHERE u."isActive" AND NOT u."isSystemAccount" AND r.name IN ('ADMIN','SUPER_ADMIN'))::int AS admins
      FROM sales_crm_members m JOIN users u ON u.id = m."userId" LEFT JOIN roles r ON r.id = u."roleId"
      WHERE m.state = 'ACTIVE'`);
    const activeMembers = rows[0]?.members ?? 0;
    const activeAdministrators = rows[0]?.admins ?? 0;
    return { membershipTable: true, activeMembers, activeAdministrators, ready: activeAdministrators > 0 };
  });
}

async function main() {
  const host = hostOf(process.env.DATABASE_URL ?? '');
  if (!isLoopback(host) && process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL !== `approved:${host}`) {
    throw new Error('DATABASE_URL is not a loopback database; refusing (a remote read needs the separate approval variable).');
  }
  const prisma = new PrismaClient();
  try {
    const status = await readiness(prisma);
    console.log(JSON.stringify(status, null, 2));
    if (!status.ready) {
      console.error('NOT READY: no active Sales CRM administrator member. CRM access stays closed for everyone until the membership reconciliation is run.');
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

/** Failure output carries a code and a short reason only: never a URL, host, user or password. */
export const safeReason = (error: any) => String(error?.message ?? 'unknown error').replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[url]').split(/\r?\n/)[0].slice(0, 160);

if (require.main === module) main().catch((error) => { console.error(`READINESS CHECK FAILED${error?.code ? ` (${error.code})` : ''}: ${safeReason(error)}`); process.exit(1); });
