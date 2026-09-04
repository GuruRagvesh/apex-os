/**
 * Attendance turbulence audit — READ ONLY.
 *
 *   AUDIT_DATABASE_URL=... npx ts-node --transpile-only scripts/audit/run-attendance-turbulence.ts
 *   ... --csv=./turbulence.csv          drill-down written locally, never printed
 *   ... --months=6                      how far back to look (default 6)
 *
 * WHY A SEPARATE ENV VAR
 *
 * It reads AUDIT_DATABASE_URL and never DATABASE_URL. A diagnostic that picks
 * up whatever connection string happens to be exported is one shell history
 * away from being pointed somewhere nobody intended, and the whole value of
 * this script is that it can be run against production without anybody having
 * to trust it. Naming its own variable makes the target a deliberate act.
 *
 * WHAT MAKES IT SAFE
 *
 * Not a promise in this comment. Two things:
 *
 *   1. Every Prisma call below is findMany / count / groupBy / aggregate, and
 *      every raw statement is a SELECT. test/unit/audit-read-only.spec.ts reads
 *      THIS FILE and fails if a write verb appears in it.
 *   2. It opens the connection with a statement that would be refused by a
 *      read-only user, so an operator who wants belt and braces can create one
 *      and this will still work.
 *
 * It prints counts. Personal data goes only into the optional CSV, which is
 * written to the local disk and never to stdout, because an audit summary gets
 * pasted into chat and a drill-down should not.
 */

import { PrismaClient } from '@prisma/client';
import { writeFileSync } from 'fs';
import {
  DISCREPANCY_CLASSES,
  autoRemediableDays,
  classifyDay,
  guessEmployment,
  monthOf,
  monthPhase,
  presenceMinutes,
  tally,
  toUnits,
  type DayFacts,
  type Observation,
} from './turbulence-classify';

const PAGE = 2000;

interface Args {
  csvPath: string | null;
  months: number;
}

export function parseArgs(argv: string[]): Args {
  const csv = argv.find((a) => a.startsWith('--csv='))?.split('=')[1] ?? null;
  const monthsRaw = argv.find((a) => a.startsWith('--months='))?.split('=')[1];
  const months = monthsRaw ? Number(monthsRaw) : 6;
  return {
    csvPath: csv,
    months: Number.isFinite(months) && months > 0 ? Math.min(months, 60) : 6,
  };
}

/** Masked target description. Never returns the credential. */
export function describeTarget(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}/${u.pathname.replace(/^\//, '')}`;
  } catch {
    return '(unparseable)';
  }
}

function since(months: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = process.env.AUDIT_DATABASE_URL;

  if (!url) {
    console.error(
      'AUDIT_DATABASE_URL is not set.\n\n' +
        'This script deliberately does not fall back to DATABASE_URL. Set it\n' +
        'explicitly for the database you intend to audit.',
    );
    process.exit(2);
  }

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const from = since(args.months);

  console.log('── Apex OS attendance turbulence audit (READ ONLY) ────────────');
  console.log(`  target          : ${describeTarget(url)}`);
  console.log(`  window          : ${from.toISOString().slice(0, 10)} → today`);
  console.log('');

  try {
    // Prove the connection is alive with a statement that writes nothing.
    await prisma.$queryRaw`SELECT 1`;

    // ── Master data ────────────────────────────────────────────────────────
    const users = await prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        joiningDate: true,
        lastWorkingDate: true,
        employmentType: true,
        probationPeriod: true,
        designation: true,
      },
    });
    const userById = new Map(users.map((u) => [u.id, u]));

    const missingJoining = users.filter((u) => !u.joiningDate);
    const ambiguousEmployment = users.filter((u) => guessEmployment(u) === 'AMBIGUOUS');

    // ── Month closes, so every day knows whether its month is sealed ───────
    const closes = await prisma.attendanceMonthClose.findMany({
      select: { month: true, status: true, finalizedAt: true, sentAt: true },
    });
    const closeByMonth = new Map(
      closes.map((c) => [c.month, { status: c.status, at: c.sentAt ?? c.finalizedAt ?? null }]),
    );

    // ── Daily attendance, paged ────────────────────────────────────────────
    const observations: Observation[] = [];
    const csvRows: string[] = [];
    let scanned = 0;
    let cursor: string | undefined;

    for (;;) {
      const page = await prisma.dailyAttendance.findMany({
        where: { date: { gte: from } },
        select: {
          id: true,
          userId: true,
          date: true,
          status: true,
          punchInAt: true,
          punchOutAt: true,
          lateMinutes: true,
          leaveDeducted: true,
          lwpDeducted: true,
          sourceFingerprint: true,
          evaluationState: true,
          updatedAt: true,
        },
        orderBy: { id: 'asc' },
        take: PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (page.length === 0) break;
      cursor = page[page.length - 1].id;
      scanned += page.length;

      for (const row of page) {
        const user = userById.get(row.userId);
        const month = monthOf(row.date);
        const close = closeByMonth.get(month);
        const facts: DayFacts = {
          userId: row.userId,
          date: row.date,
          status: String(row.status),
          punchInAt: row.punchInAt,
          punchOutAt: row.punchOutAt,
          lateMinutes: row.lateMinutes ?? 0,
          leaveDeducted: row.leaveDeducted,
          lwpDeducted: row.lwpDeducted,
          sourceFingerprint: row.sourceFingerprint,
          evaluationState: String(row.evaluationState),
          updatedAt: row.updatedAt,
          joiningDate: user?.joiningDate ?? null,
          lastWorkingDate: user?.lastWorkingDate ?? null,
          monthCloseStatus: close?.status ?? null,
          monthClosedAt: close?.at ?? null,
        };

        const phase = monthPhase(facts.monthCloseStatus);
        for (const classKey of classifyDay(facts)) {
          observations.push({ classKey, userId: row.userId, month, phase });
          if (args.csvPath) {
            csvRows.push(
              [
                classKey,
                row.id,
                row.userId,
                row.date.toISOString().slice(0, 10),
                month,
                phase,
                String(row.status),
                String(row.lateMinutes ?? 0),
                String(row.leaveDeducted ?? ''),
                String(presenceMinutes(facts) ?? ''),
              ].join(','),
            );
          }
        }
      }
    }

    // ── Raw evidence checks (SELECT only) ──────────────────────────────────
    const dupes = await prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT COUNT(*)::bigint AS n FROM (
        SELECT "userId", "businessDate", "type"
        FROM "attendance_punch_evidence"
        WHERE "businessDate" >= ${from}
        GROUP BY 1, 2, 3
        HAVING COUNT(*) > 1
      ) d`;

    const evidenceTotal = await prisma.attendancePunchEvidence.count({
      where: { businessDate: { gte: from } },
    });

    // Business-date vs its own timestamp, in company time.
    const dateMismatch = await prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT COUNT(*)::bigint AS n
      FROM "attendance_punch_evidence"
      WHERE "businessDate" >= ${from}
        AND "businessDate" <> (("serverOccurredAt" AT TIME ZONE 'Asia/Kolkata')::date)`;

    const undatedApprovals = await prisma.attendanceRegularization.count({
      where: { status: 'HR_APPROVED', hrDecisionAt: null },
    });

    const photoCount = await prisma.attendancePunchPhoto.count();
    const evidenceWithPhoto = await prisma.attendancePunchEvidence.count({
      where: { photoAssetId: { not: null } },
    });

    // Required-hours divergence between a shift and its parent policy.
    const divergence = await prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT COUNT(*)::bigint AS n
      FROM "shift_policies" s
      JOIN "attendance_policies" p ON p."id" = s."attendancePolicyId"
      WHERE s."status" = 'ACTIVE'
        AND s."minimumWorkingMinutes" <> p."minimumWorkingMinutes"`;

    // Float distribution: what values actually exist today.
    const floatValues = await prisma.$queryRaw<Array<{ v: number | null; n: bigint }>>`
      SELECT "leaveDeducted" AS v, COUNT(*)::bigint AS n
      FROM "daily_attendance"
      WHERE "date" >= ${from}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 20`;

    // ── Report ─────────────────────────────────────────────────────────────
    const tallies = tally(observations);

    console.log(`  employee-days scanned : ${scanned}`);
    console.log(`  active employees      : ${users.length}`);
    console.log('');
    console.log('── DISCREPANCY CLASSES ────────────────────────────────────────');
    console.log(
      '  SEV  CLASS'.padEnd(52) +
        'DAYS'.padStart(8) +
        'EMPL'.padStart(6) +
        'OPEN'.padStart(7) +
        'FINAL'.padStart(7) +
        'SENT'.padStart(6),
    );
    for (const t of tallies) {
      console.log(
        `  ${t.severity}   ${t.title}`.padEnd(52) +
          String(t.employeeDays).padStart(8) +
          String(t.employees).padStart(6) +
          String(t.byPhase.OPEN).padStart(7) +
          String(t.byPhase.FINALIZED).padStart(7) +
          String(t.byPhase.SENT).padStart(6),
      );
      console.log(
        `        months: ${t.months.join(', ') || '(none)'} | remediation: ${t.remediation} | ` +
          `auto-remediable(open): ${autoRemediableDays(t)}`,
      );
    }
    for (const c of DISCREPANCY_CLASSES) {
      if (!tallies.some((t) => t.key === c.key)) {
        console.log(`  ${c.severity}   ${c.title}`.padEnd(52) + '0'.padStart(8));
      }
    }

    console.log('');
    console.log('── MASTER DATA ────────────────────────────────────────────────');
    console.log(`  active employees with no joiningDate       : ${missingJoining.length}`);
    console.log(`  employment category not derivable          : ${ambiguousEmployment.length}`);

    console.log('');
    console.log('── RAW EVIDENCE ───────────────────────────────────────────────');
    console.log(`  punch evidence rows in window              : ${evidenceTotal}`);
    console.log(`  (user, date, type) groups with >1 row      : ${Number(dupes[0]?.n ?? 0)}`);
    console.log(`  businessDate <> company date of timestamp  : ${Number(dateMismatch[0]?.n ?? 0)}`);
    console.log(`  HR_APPROVED corrections with no decision at: ${undatedApprovals}`);

    console.log('');
    console.log('── PHOTO EVIDENCE ─────────────────────────────────────────────');
    console.log(`  attendance_punch_photos rows (all time)    : ${photoCount}`);
    console.log(`  evidence rows carrying a photo             : ${evidenceWithPhoto}`);
    console.log(
      photoCount === 0
        ? '  → archive "zero candidates" is an EMPTY TABLE, not a filter fault.'
        : '  → photos exist; archive coverage must be reconciled.',
    );

    console.log('');
    console.log('── POLICY CONFLICT ────────────────────────────────────────────');
    console.log(`  ACTIVE shifts disagreeing with their policy: ${Number(divergence[0]?.n ?? 0)}`);

    console.log('');
    console.log('── LEAVE DEDUCTION VALUES PRESENT ─────────────────────────────');
    for (const row of floatValues) {
      const units = toUnits(row.v);
      console.log(
        `  ${String(row.v ?? 'null').padEnd(24)} rows: ${String(Number(row.n)).padStart(7)}  ` +
          `units: ${units === null ? 'NOT REPRESENTABLE' : units}`,
      );
    }

    if (args.csvPath) {
      writeFileSync(
        args.csvPath,
        'class,dailyAttendanceId,userId,date,month,phase,status,lateMinutes,leaveDeducted,presenceMinutes\n' +
          csvRows.join('\n'),
        'utf8',
      );
      // The count is taken BEFORE the log line, so no drill-down identifier is
      // ever an argument to console.log -- which is the property the read-only
      // guard checks for, and it should stay checkable by reading one line.
      const drillDownRows = csvRows.length;
      console.log('');
      console.log(`  drill-down written to ${args.csvPath} (${drillDownRows} rows, not printed)`);
    }

    console.log('');
    console.log('AUDIT COMPLETE. Nothing was written to the database.');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('\nAUDIT ABORTED:', err?.message ?? err);
    process.exit(1);
  });
}
