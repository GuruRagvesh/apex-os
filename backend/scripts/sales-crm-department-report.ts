/**
 * Sales CRM Phase 0B — read-only department listing for the access mapping.
 *
 * STRICTLY READ ONLY. Runs inside a READ ONLY transaction, refuses any
 * mutation-looking flag, and prints only department ids, names and user
 * counts (no emails, no personal data, no connection details). It works
 * before and after the Phase 0B migration: if departments.salesCrmDefaultAccess
 * does not exist yet, the column is reported as "not migrated".
 *
 * It does NOT set Department.salesCrmDefaultAccess. Enabling the flag for the
 * approved department ids is a separate, explicitly approved step.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-department-report.ts [--json]
 *
 * Requires DATABASE_URL for the database being inspected.
 */
import { PrismaClient } from '@prisma/client';

const FORBIDDEN_FLAGS = ['--apply', '--write', '--fix', '--update', '--enable', '--commit', '--execute'];
/** Names checked for the report only. Authorization never uses names. */
const INTENDED = ['Sales & Delivery', 'Corporate Training'];
const WATCH = ['Content Sales', 'Sales Delivery', 'Leadership', 'Platform'];

function normalize(name: string): string {
  return name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
}

async function main() {
  const args = process.argv.slice(2);
  const bad = args.find((a) => FORBIDDEN_FLAGS.includes(a));
  if (bad) {
    console.error(`Refusing to run: ${bad} looks like a write. This report is read-only.`);
    process.exit(2);
  }
  const asJson = args.includes('--json');
  const prisma = new PrismaClient();
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const column = await tx.$queryRawUnsafe<Array<{ exists: boolean }>>(
        `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'departments' AND column_name = 'salesCrmDefaultAccess') AS "exists"`,
      );
      const migrated = Boolean(column[0]?.exists);
      const rows = await tx.$queryRawUnsafe<Array<any>>(`
        SELECT d."id", d."name",
               ${migrated ? 'd."salesCrmDefaultAccess"' : 'NULL::boolean'} AS "salesCrmDefaultAccess",
               COUNT(u."id") FILTER (WHERE u."isActive" = true AND u."isSystemAccount" = false)::int AS "activeUsers",
               COUNT(u."id") FILTER (WHERE u."isSystemAccount" = false)::int AS "allUsers"
        FROM "departments" d
        LEFT JOIN "users" u ON u."departmentId" = d."id"
        GROUP BY d."id", d."name"
        ORDER BY d."name"`);
      const noDept = await tx.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT COUNT(*)::int AS n FROM "users" WHERE "departmentId" IS NULL AND "isSystemAccount" = false AND "isActive" = true`,
      );
      return { migrated, rows, activeWithoutDepartment: noDept[0]?.n ?? 0 };
    });

    const byNorm = new Map(result.rows.map((r) => [normalize(r.name), r]));
    const checks = [...INTENDED, ...WATCH].map((name) => {
      const hit = byNorm.get(normalize(name));
      return { lookedFor: name, found: Boolean(hit), id: hit?.id ?? null, exactName: hit?.name ?? null, activeUsers: hit?.activeUsers ?? 0 };
    });
    const salesAndDelivery = checks.find((c) => c.lookedFor === 'Sales & Delivery')!;
    const contentSales = checks.find((c) => c.lookedFor === 'Content Sales')!;
    const notes: string[] = [];
    if (!salesAndDelivery.found) notes.push('"Sales & Delivery" was NOT found. Decide whether "Content Sales" is renamed, retained separately or mapped. Nothing was changed.');
    if (salesAndDelivery.found && contentSales.found) notes.push('"Sales & Delivery" and "Content Sales" both exist as separate departments. They are not treated as the same.');
    if (!result.migrated) notes.push('departments.salesCrmDefaultAccess does not exist yet (Phase 0B migration not applied here).');
    const flagged = result.rows.filter((r) => r.salesCrmDefaultAccess === true).map((r) => r.name);
    const report = {
      generatedAt: new Date().toISOString(),
      readOnly: true,
      migrationApplied: result.migrated,
      currentlyFlagged: flagged,
      intendedFlagTargets: INTENDED,
      checks,
      activeUsersWithoutDepartment: result.activeWithoutDepartment,
      departments: result.rows,
      notes,
    };
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log('Sales CRM department report (read-only)');
    console.log(`Migration applied: ${report.migrationApplied ? 'yes' : 'no'}   Flagged now: ${flagged.join(', ') || 'none'}`);
    console.log('\nDepartments:');
    console.table(result.rows.map((r) => ({ id: r.id, name: r.name, crmDefault: r.salesCrmDefaultAccess ?? 'n/a', activeUsers: r.activeUsers, allUsers: r.allUsers })));
    console.log('Checks:');
    console.table(checks);
    console.log(`Active users with no department: ${report.activeUsersWithoutDepartment}`);
    for (const note of notes) console.log(`NOTE: ${note}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(`Report failed: ${error?.message ?? error}`);
  process.exit(1);
});
