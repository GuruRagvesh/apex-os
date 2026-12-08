/**
 * Sales CRM membership readiness check. STRICTLY READ ONLY. Run it after seeding or onboarding users and after the
 * reconciliation to confirm the allowlist can actually be administered.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-membership-readiness.ts
 *
 * Exit code 1 with "NOT READY" when the membership table is missing, when there is no ACTIVE member who is an active, non-system
 * ADMIN or SUPER_ADMIN, or when the approved Sales CRM administrator (APPROVED_CRM_ADMINISTRATOR_EMAIL, matched case-insensitively
 * to exactly one account) is not an active, non-system SUPER_ADMIN with an ACTIVE membership. Entitlement stays fail-closed in every
 * one of those cases. Local databases only, unless the same separate read-only approval variable as the dry run is supplied; it
 * prints no credentials or connection details.
 */
import { PrismaClient } from '@prisma/client';
import { APPROVED_CRM_ADMINISTRATOR_EMAIL, TARGETS, hostOf, isLoopback } from './sales-crm-membership-dry-run';

export interface ApprovedAdministratorStatus {
  email: string;
  /** Accounts whose lower-cased email equals the approved address. Anything other than 1 is not ready. */
  accounts: number;
  /** Exactly one account, active, non-system, SUPER_ADMIN, with an ACTIVE membership. */
  activeMember: boolean;
}

export interface Readiness {
  membershipTable: boolean;
  activeMembers: number;
  activeAdministrators: number;
  approvedAdministrator: ApprovedAdministratorStatus;
  /** Approved people (lower-cased emails) WITHOUT an ACTIVE membership. Reported, not part of `ready`: an approved person whose
   *  account is inactive or missing (e.g. the two people awaiting reactivation) is expected here until onboarding or reactivation. Anyone else listed
   *  means the membership reconciliation has not been run on this database. */
  approvedWithoutActiveMembership: string[];
  ready: boolean;
}

export async function readiness(prisma: PrismaClient): Promise<Readiness> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const notReadyAdmin: ApprovedAdministratorStatus = { email: APPROVED_CRM_ADMINISTRATOR_EMAIL, accounts: 0, activeMember: false };
    const exists = await tx.$queryRawUnsafe<Array<{ exists: boolean }>>(`SELECT to_regclass('sales_crm_members') IS NOT NULL AS exists`);
    const approvedEmails = TARGETS.map((t) => t.email.toLowerCase()).sort();
    if (!exists[0]?.exists) return { membershipTable: false, activeMembers: 0, activeAdministrators: 0, approvedAdministrator: notReadyAdmin, approvedWithoutActiveMembership: approvedEmails, ready: false };
    const rows = await tx.$queryRawUnsafe<Array<{ members: number; admins: number }>>(`
      SELECT count(*)::int AS members,
             count(*) FILTER (WHERE u."isActive" AND NOT u."isSystemAccount" AND r.name IN ('ADMIN','SUPER_ADMIN'))::int AS admins
      FROM sales_crm_members m JOIN users u ON u.id = m."userId" LEFT JOIN roles r ON r.id = u."roleId"
      WHERE m.state = 'ACTIVE'`);
    const admin = await tx.$queryRawUnsafe<Array<{ accounts: number; valid: number }>>(`
      SELECT count(*)::int AS accounts,
             count(*) FILTER (WHERE u."isActive" AND NOT u."isSystemAccount" AND r.name = 'SUPER_ADMIN' AND m.state = 'ACTIVE')::int AS valid
      FROM users u LEFT JOIN roles r ON r.id = u."roleId" LEFT JOIN sales_crm_members m ON m."userId" = u.id
      WHERE lower(u.email) = $1`, APPROVED_CRM_ADMINISTRATOR_EMAIL);
    const covered = await tx.$queryRawUnsafe<Array<{ email: string }>>(`
      SELECT DISTINCT lower(u.email) AS email FROM sales_crm_members m JOIN users u ON u.id = m."userId"
      WHERE m.state = 'ACTIVE' AND lower(u.email) = ANY($1::text[])`, approvedEmails);
    const coveredSet = new Set(covered.map((r) => r.email));
    const approvedWithoutActiveMembership = approvedEmails.filter((email) => !coveredSet.has(email));
    const activeMembers = rows[0]?.members ?? 0;
    const activeAdministrators = rows[0]?.admins ?? 0;
    const accounts = admin[0]?.accounts ?? 0;
    const approvedAdministrator = { email: APPROVED_CRM_ADMINISTRATOR_EMAIL, accounts, activeMember: accounts === 1 && (admin[0]?.valid ?? 0) === 1 };
    return { membershipTable: true, activeMembers, activeAdministrators, approvedAdministrator, approvedWithoutActiveMembership, ready: activeAdministrators > 0 && approvedAdministrator.activeMember };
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
    if (status.approvedWithoutActiveMembership.length) {
      console.warn(`WARNING: ${status.approvedWithoutActiveMembership.length} approved people have no ACTIVE Sales CRM membership. Run the membership reconciliation (and then the access-profile reconciliation) unless each of them is a known deferral (inactive or not yet onboarded).`);
    }
    if (!status.ready) {
      console.error(status.activeAdministrators > 0 && !status.approvedAdministrator.activeMember
        ? `NOT READY: the approved Sales CRM administrator (${status.approvedAdministrator.email}) is not an active SUPER_ADMIN member.`
        : 'NOT READY: no active Sales CRM administrator member. CRM access stays closed for everyone until the membership reconciliation is run.');
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

/** Failure output carries a code and a short reason only: never a URL, host, user or password. */
export const safeReason = (error: any) => String(error?.message ?? 'unknown error').replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[url]').split(/\r?\n/)[0].slice(0, 160);

if (require.main === module) main().catch((error) => { console.error(`READINESS CHECK FAILED${error?.code ? ` (${error.code})` : ''}: ${safeReason(error)}`); process.exit(1); });
