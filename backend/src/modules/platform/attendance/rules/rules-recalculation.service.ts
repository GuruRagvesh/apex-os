import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { DailyAttendanceEvaluatorService } from '../evaluation/daily-attendance-evaluator.service';
import type { DailyAttendanceResult } from '../evaluation/daily-attendance.types';
import { AttendanceRulesService } from './attendance-rules.service';
import { LeaveLedgerService } from './leave-ledger.service';
import { daysToUnits, unitsText } from './attendance-rules';

/** Days worked out at the same time for one person. */
const PARALLEL = 6;

/**
 * Applying the rules to days that are already stored.
 *
 * One person at a time, so a page can show progress and nothing runs for
 * minutes. preview() writes nothing and shows the person's year before and
 * after; apply() does exactly what the preview showed. Days in a month closed
 * for payroll or sent to Finance are never changed.
 */
@Injectable()
export class RulesRecalculationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: AccessPolicyService,
    private readonly events: EventLoggerService,
    private readonly rules: AttendanceRulesService,
    private readonly ledger: LeaveLedgerService,
    private readonly evaluator: DailyAttendanceEvaluatorService,
  ) {}

  private assertMay(actor: any) {
    if (!this.access.isAdmin(actor)) throw new ForbiddenException('Only an Admin or Super Admin can recalculate attendance.');
  }

  /** Everyone with an attendance record in the year. */
  async people(actor: any, yearInput?: string) {
    this.assertMay(actor);
    const { year, range } = await this.window(yearInput);
    const people = await this.prisma.user.findMany({
      where: { isSystemAccount: false, dailyAttendanceRecords: { some: { date: range } } },
      select: { id: true, name: true, employeeId: true },
      orderBy: { name: 'asc' },
    });
    return { year, people };
  }

  private async window(yearInput?: string) {
    const year = this.ledger.cleanYear(yearInput);
    if (!(await this.ledger.governs(year))) throw new BadRequestException('Save the attendance and leave rules for this year first.');
    const b = this.tva.financialYearBounds(`${year}-${year + 1}`);
    return { year, range: { gte: b.start, lte: b.end } };
  }

  private async changes(userId: string, range: { gte: Date; lte: Date }) {
    const rows = await this.prisma.dailyAttendance.findMany({
      where: { userId, date: range },
      select: { date: true, status: true, leaveDeducted: true, lwpDeducted: true, sourceFingerprint: true },
      orderBy: { date: 'asc' },
    });
    const closed = new Set(
      (await this.prisma.attendanceMonthClose.findMany({ where: { status: { in: ['FINALIZED', 'SENT'] } }, select: { month: true } })).map((m) => m.month),
    );
    const today = this.tva.companyToday();
    const out: Array<{ date: string; before: (typeof rows)[number]; result: DailyAttendanceResult }> = [];
    let closedDays = 0;
    const open = rows.filter((r) => {
      const date = r.date.toISOString().slice(0, 10);
      // Today is still being lived; the nightly run settles it.
      if (date >= today) return false;
      if (closed.has(date.slice(0, 7))) { closedDays += 1; return false; }
      return true;
    });
    for (let i = 0; i < open.length; i += PARALLEL) {
      const chunk = open.slice(i, i + PARALLEL);
      const results = await Promise.all(chunk.map((r) => this.evaluator.evaluate(userId, r.date.toISOString().slice(0, 10))));
      chunk.forEach((before, n) => {
        const result = results[n];
        if (result.official && result.cut && result.sourceFingerprint !== before.sourceFingerprint) {
          out.push({ date: before.date.toISOString().slice(0, 10), before, result });
        }
      });
    }
    return { changes: out, closedDays, rows };
  }

  async preview(actor: any, userId: string, yearInput?: string) {
    this.assertMay(actor);
    const { year, range } = await this.window(yearInput);
    const { changes, closedDays, rows } = await this.changes(userId, range);
    const overrides = new Map(changes.map((c) => [c.date, { cutUnits: c.result.cut!.units, leaveEligible: c.result.cut!.leaveEligible, leaveType: c.result.cut!.leaveType }]));
    const after = await this.ledger.personYear(userId, year, this.prisma, overrides);
    const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + daysToUnits(pick(r)), 0);
    return {
      userId,
      year,
      changedDays: changes.length,
      closedDays,
      before: { leave: unitsText(sum((r) => r.leaveDeducted)), salary: unitsText(sum((r) => r.lwpDeducted)) },
      after: { leave: unitsText(after!.used), salary: unitsText(after!.unpaid), left: unitsText(after!.left) },
      days: changes.map((c) => ({
        date: c.date,
        beforeStatus: c.before.status,
        afterStatus: c.result.status,
        before: unitsText(daysToUnits(c.before.leaveDeducted) + daysToUnits(c.before.lwpDeducted)),
        after: unitsText(c.result.cut!.units),
        reasons: c.result.cut!.detail.map((l) => ({ label: l.label, amount: unitsText(l.units) })),
      })),
    };
  }

  async apply(actor: any, userId: string, yearInput?: string) {
    this.assertMay(actor);
    const { year, range } = await this.window(yearInput);
    const { changes } = await this.changes(userId, range);
    const changed = await this.prisma.$transaction(
      async (tx) => {
        let n = 0;
        for (const c of changes) if (await this.evaluator.reviseForRules(tx, userId, c.date, c.result)) n += 1;
        await this.ledger.sync(userId, year, tx);
        return n;
      },
      { timeout: 120_000 },
    );
    if (changed > 0) {
      this.events
        .log({ actorId: actor?.id ?? actor?.sub, entityType: 'User', entityId: userId, action: 'ATTENDANCE_RULES_RECALCULATED' as any, metadata: { year, changedDays: changed } })
        .catch(() => {});
    }
    return { userId, changedDays: changed };
  }
}
