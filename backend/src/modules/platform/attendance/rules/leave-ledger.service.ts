import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { AttendanceRulesService } from './attendance-rules.service';
import { DAY_UNITS, daysToUnits, isInternPerson, isUnpaidPerson, toUnits, unitsText, unitsToDays, type LeavePoolName } from './attendance-rules';
import { projectLedger, type LedgerDay, type LedgerInput, type LedgerResult } from './leave-ledger';

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export interface PersonLeaveYear extends LedgerResult {
  year: number;
  yearStart: string;
  yearEnd: string;
  intern: boolean;
  noSalary: boolean;
  joinedOn: string | null;
  /** The last day that has an attendance record. */
  recordedThrough: string | null;
  dayDates: string[];
}

/**
 * The leave ledger (LeaveLedgerEntry): reads the days, works the leave out with
 * projectLedger(), and keeps the stored lines and each day's leave / unpaid
 * split in step. It decides nothing itself.
 */
@Injectable()
export class LeaveLedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: AccessPolicyService,
    private readonly events: EventLoggerService,
    private readonly rules: AttendanceRulesService,
  ) {}

  private bounds(year: number) {
    const b = this.tva.financialYearBounds(`${year}-${year + 1}`);
    return { yearStart: this.tva.companyBusinessDate(b.start), yearEnd: this.tva.companyBusinessDate(b.end) };
  }

  yearOf(businessDate: string): number {
    return this.tva.financialYear(new Date(`${businessDate}T12:00:00.000Z`)).startYear;
  }

  /** Whether the rules, and so this ledger, are the answer for a financial year. */
  async governs(year: number): Promise<boolean> {
    const { yearStart, yearEnd } = this.bounds(year);
    return (await this.rules.rulesForYear(yearStart, yearEnd)) !== null;
  }

  /**
   * A person's leave for a year, worked out from their days. Null when the
   * rules do not reach that year. `overrides` replaces the cut of some days, to
   * show what a recalculation would do before it is done.
   */
  async personYear(
    userId: string,
    year: number,
    client: any = this.prisma,
    overrides?: Map<string, { cutUnits: number; leaveEligible: boolean; leaveType: string | null }>,
  ): Promise<PersonLeaveYear | null> {
    const { yearStart, yearEnd } = this.bounds(year);
    const governing = await this.rules.rulesForYear(yearStart, yearEnd);
    if (!governing) return null;
    const range = { gte: new Date(`${yearStart}T00:00:00.000Z`), lte: new Date(`${yearEnd}T00:00:00.000Z`) };
    const [user, rows, closes, adjustments, sheet] = await Promise.all([
      client.user.findUnique({
        where: { id: userId },
        select: { joiningDate: true, internshipStartedOn: true, lastWorkingDate: true, employmentType: true, role: { select: { name: true } } },
      }),
      client.dailyAttendance.findMany({
        where: { userId, date: range },
        select: { id: true, date: true, status: true, decidedBy: true, cutUnits: true, cutLeaveEligible: true, leaveType: true, leaveRequestId: true, leaveDeducted: true, lwpDeducted: true },
        orderBy: { date: 'asc' },
      }),
      client.attendanceMonthClose.findMany({
        where: { status: { in: ['FINALIZED', 'SENT'] }, month: { gte: yearStart.slice(0, 7), lte: yearEnd.slice(0, 7) } },
        select: { month: true },
      }),
      client.leaveLedgerEntry.findMany({
        where: { userId, financialYear: year, kind: 'ADJUSTMENT', reversedAt: null },
        select: { lineKey: true, entryDate: true, pool: true, units: true, reason: true },
      }),
      client.employeeLeaveBalance.findUnique({
        where: { userId_financialYear: { userId, financialYear: year } },
        select: { kind: true, days: true, asOfDate: true },
      }),
    ]);
    if (!user) throw new NotFoundException('That person is not in Apex.');
    const requestIds = [...new Set(rows.map((r: any) => r.leaveRequestId).filter(Boolean))] as string[];
    const requests = requestIds.length
      ? await client.leaveRequest.findMany({ where: { id: { in: requestIds } }, select: { id: true, type: true, submissionMode: true } })
      : [];
    const emergency = new Set(requests.filter((r: any) => r.type === 'EMERGENCY' || r.submissionMode === 'EMERGENCY').map((r: any) => r.id));
    const closed = new Set(closes.map((c: any) => c.month));

    const today = this.tva.companyToday();
    const days: LedgerDay[] = rows.map((r: any) => {
      const date = iso(r.date)!;
      // No punch yet today is not an absence: the day costs leave only once it is over.
      const notOver = date === today && r.status === 'ABSENT' && r.decidedBy === 'AUTO';
      const o = overrides?.get(date);
      const cutUnits = o ? o.cutUnits : r.cutUnits;
      return {
        id: r.id,
        date,
        leaveRequestId: r.leaveRequestId,
        // A closed month was already reported to Finance: its split stands.
        cutUnits: closed.has(date.slice(0, 7)) ? null : notOver ? 0 : cutUnits ?? null,
        leaveEligible: o ? o.leaveEligible : r.cutLeaveEligible ?? true,
        emergencyFirst: (o ? o.leaveType : r.leaveType) === 'EMERGENCY' || emergency.has(r.leaveRequestId),
        storedLeaveUnits: daysToUnits(r.leaveDeducted),
        storedUnpaidUnits: daysToUnits(r.lwpDeducted),
      };
    });
    const intern = isInternPerson({ role: user.role?.name, employmentType: user.employmentType });
    const noSalary = isUnpaidPerson(user);
    const versions = await this.rules.versions();
    const input: LedgerInput = {
      rules: governing.rules,
      fundingOrderOn: (date) => (versions.find((v) => v.effectiveFrom <= date) ?? governing).rules.fundingOrder,
      ruleVersionId: governing.id,
      yearStart,
      yearEnd,
      today,
      joinedOn: iso(user.joiningDate),
      leftOn: iso(user.lastWorkingDate),
      intern,
      internFrom: iso(user.internshipStartedOn),
      noSalary,
      days,
      adjustments: adjustments.map((a: any) => ({ key: a.lineKey, date: iso(a.entryDate)!, pool: a.pool, units: a.units, reason: a.reason })),
      // "Left on a day" is a fact HR counted. "Days for the year" is not: the rules give those.
      hrBalance:
        sheet?.kind === 'LEFT_ON_DATE' && sheet.asOfDate
          ? { date: iso(sheet.asOfDate)!, units: daysToUnits(Number(sheet.days)), reason: 'Leave left, from HR’s balance sheet' }
          : null,
    };
    return {
      ...projectLedger(input),
      year,
      yearStart,
      yearEnd,
      intern,
      noSalary,
      joinedOn: input.joinedOn,
      recordedThrough: days.length ? days[days.length - 1].date : null,
      dayDates: days.map((d) => d.date),
    };
  }

  /**
   * Brings a person's stored lines, and the leave / unpaid split on their days,
   * in line with the days as they are now. Idempotent. Runs inside `tx` when a
   * caller is changing a day, so the day and its ledger commit together.
   */
  async sync(userId: string, year: number, tx?: any): Promise<void> {
    if (!(await this.governs(year))) return;
    if (tx) return this.syncIn(tx, userId, year);
    await this.prisma.$transaction((t) => this.syncIn(t, userId, year), { timeout: 30_000 });
  }

  private async syncIn(tx: any, userId: string, year: number): Promise<void> {
    // One writer per person: two days saved together must not both start from the old lines.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`leave-ledger:${userId}`}))`;
    const result = (await this.personYear(userId, year, tx))!;
    const stored = await tx.leaveLedgerEntry.findMany({ where: { userId, financialYear: year, reversedAt: null } });
    const wanted = new Map(result.lines.map((l) => [l.key, l]));

    const stale = stored.filter((s: any) => {
      const w = wanted.get(s.lineKey);
      return !w || w.units !== s.units || w.date !== iso(s.entryDate);
    });
    const kept = new Set(stored.filter((s: any) => !stale.includes(s)).map((s: any) => s.lineKey));
    if (stale.length) {
      await tx.leaveLedgerEntry.updateMany({
        where: { id: { in: stale.map((s: any) => s.id) } },
        data: { reversedAt: this.tva.now(), reversedReason: 'Worked out again from the attendance days' },
      });
    }
    const fresh = result.lines.filter((l) => !kept.has(l.key));
    if (fresh.length) {
      await tx.leaveLedgerEntry.createMany({
        data: fresh.map((l) => ({
          userId,
          financialYear: year,
          entryDate: new Date(`${l.date}T00:00:00.000Z`),
          kind: l.kind,
          pool: l.pool,
          units: l.units,
          lineKey: l.key,
          dailyAttendanceId: l.dayId ?? null,
          leaveRequestId: l.leaveRequestId ?? null,
          ruleVersionId: l.ruleVersionId ?? null,
          reason: l.reason ?? null,
        })),
      });
    }

    // Every register, report and payroll file reads these two figures.
    const days = await tx.dailyAttendance.findMany({
      where: { id: { in: [...result.days].filter(([, d]) => d.writable).map(([id]) => id) } },
      select: { id: true, leaveDeducted: true, lwpDeducted: true },
    });
    for (const day of days) {
      const split = result.days.get(day.id)!;
      if (daysToUnits(day.leaveDeducted) === split.leaveUnits && daysToUnits(day.lwpDeducted) === split.unpaidUnits) continue;
      await tx.dailyAttendance.update({
        where: { id: day.id },
        data: { leaveDeducted: unitsToDays(split.leaveUnits), lwpDeducted: unitsToDays(split.unpaidUnits) },
      });
    }
  }

  // ─────────────────────────── what people read and change ───────────────────────────

  /** One person's leave statement: every credit, cut and adjustment, with its reason. */
  async statement(actor: any, userId: string, yearInput?: string | number) {
    const self = (actor?.id ?? actor?.sub) === userId;
    if (!self && !this.access.isHrOrAdmin(actor)) throw new ForbiddenException('Only HR or an administrator can see this person’s leave record.');
    const year = this.cleanYear(yearInput);
    const result = await this.personYear(userId, year);
    if (!result) return { active: false as const, year };
    const [person, rows] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { name: true, employeeId: true } }),
      this.prisma.dailyAttendance.findMany({
        where: { id: { in: [...result.days].filter(([, d]) => d.leaveUnits > 0 || d.unpaidUnits > 0 || d.overUnits > 0).map(([id]) => id) } },
        select: { id: true, date: true, status: true, punchInAt: true, punchOutAt: true, cutUnits: true, cutDetail: true, decidedBy: true, leaveType: true, evaluationState: true },
        orderBy: { date: 'desc' },
      }),
    ]);
    const pool = (p: { given: number; used: number; left: number }) => ({ given: unitsText(p.given), used: unitsText(p.used), left: unitsText(p.left) });
    return {
      active: true as const,
      year,
      from: result.yearStart,
      to: result.yearEnd,
      person: { id: userId, name: person?.name ?? '', employeeId: person?.employeeId ?? null, intern: result.intern, noSalary: result.noSalary, joinedOn: result.joinedOn },
      totals: {
        given: unitsText(result.given),
        adjusted: unitsText(result.adjusted),
        lapsed: unitsText(result.lapsed),
        used: unitsText(result.used),
        left: unitsText(result.left),
        unpaid: unitsText(result.unpaid),
        overLeave: unitsText(result.overLeave),
      },
      /** HR's balance sheet decides up to this day; earlier days are listed but already inside it. */
      startsFrom: result.startsFrom ? { date: result.startsFrom.date, left: unitsText(result.startsFrom.units) } : null,
      pools: result.intern ? { monthly: pool(result.pools.MONTHLY) } : { ...(result.pools.MONTHLY.given ? { monthly: pool(result.pools.MONTHLY) } : {}), casual: pool(result.pools.CASUAL), emergency: pool(result.pools.EMERGENCY) },
      credits: result.lines
        .filter((l) => l.kind === 'CREDIT' || l.kind === 'LAPSED' || l.kind === 'ADJUSTMENT')
        .map((l) => ({ date: l.date, kind: l.kind, pool: l.pool, amount: unitsText(l.units), reason: l.reason ?? null })),
      days: rows.map((r) => {
        const split = result.days.get(r.id)!;
        return {
          date: iso(r.date)!,
          status: r.status,
          punchInAt: r.punchInAt?.toISOString() ?? null,
          punchOutAt: r.punchOutAt?.toISOString() ?? null,
          decidedBy: r.decidedBy,
          leaveType: r.leaveType,
          needsReview: r.evaluationState === 'NEEDS_REVIEW',
          inHrBalance: result.startsFrom !== null && iso(r.date)! <= result.startsFrom.date,
          reasons: Array.isArray(r.cutDetail) ? (r.cutDetail as any[]).map((l) => ({ label: String(l.label), amount: unitsText(Number(l.units)) })) : [],
          cut: unitsText(split.leaveUnits + split.unpaidUnits + split.overUnits),
          leave: unitsText(split.leaveUnits),
          salary: unitsText(split.unpaidUnits),
          overLeave: unitsText(split.overUnits),
        };
      }),
    };
  }

  /** HR adds or takes leave for one person, with a reason (owner, 29 Dec 2026: HR and admins). */
  async adjust(actor: any, userId: string, body: { year?: number | string; pool?: string; days?: string | number; date?: string; reason?: string }) {
    this.mayChange(actor, userId);
    const year = this.cleanYear(body?.year);
    if (!(await this.governs(year))) throw new BadRequestException('The attendance and leave rules do not cover this year.');
    const pool = String(body?.pool ?? 'CASUAL') as LeavePoolName;
    if (!['CASUAL', 'EMERGENCY', 'MONTHLY'].includes(pool)) throw new BadRequestException('Choose casual or emergency leave.');
    const text = String(body?.days ?? '').trim();
    const sign = text.startsWith('-') ? -1 : 1;
    const units = toUnits(text.replace(/^[+-]/, ''));
    if (!units || units > 60 * DAY_UNITS) throw new BadRequestException('Write the days to add or take away, such as 1, -0.5 or 1/3.');
    const reason = String(body?.reason ?? '').trim();
    if (reason.length < 5 || reason.length > 300) throw new BadRequestException('Write a short reason (5 to 300 characters).');
    const { yearStart, yearEnd } = this.bounds(year);
    const sheet = await this.prisma.employeeLeaveBalance.findUnique({
      where: { userId_financialYear: { userId, financialYear: year } },
      select: { kind: true, asOfDate: true },
    });
    const countedOn = sheet?.kind === 'LEFT_ON_DATE' ? iso(sheet.asOfDate) : null;
    const today = this.tva.companyToday();
    const date = String(body?.date ?? (countedOn ? (today > yearEnd ? yearEnd : today) : yearStart));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < yearStart || date > yearEnd) throw new BadRequestException('The day must be in the financial year.');
    if (countedOn && date <= countedOn) throw new BadRequestException(`HR’s balance sheet decides the leave up to ${countedOn}. Pick a later day.`);
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!person) throw new NotFoundException('That person is not in Apex.');
    const actorId = actor?.id ?? actor?.sub;
    const id = await this.prisma.$transaction(async (tx: any) => {
      const row = await tx.leaveLedgerEntry.create({
        data: {
          userId, financialYear: year, entryDate: new Date(`${date}T00:00:00.000Z`), kind: 'ADJUSTMENT', pool, units: sign * units,
          lineKey: `ADJUSTMENT:${this.tva.now().getTime()}:${actorId}`, reason, actorId, actorName: actor?.name ?? 'Unknown',
        },
      });
      await this.syncIn(tx, userId, year);
      return row.id;
    }, { timeout: 30_000 });
    this.events
      .log({ actorId, entityType: 'LeaveLedgerEntry', entityId: id, action: 'LEAVE_ADJUSTED' as any, metadata: { userId, year, pool, days: unitsText(sign * units), date, reason } })
      .catch(() => {});
    return { ok: true };
  }

  /** HR, Admin and Super Admin change leave; HR never their own. */
  private mayChange(actor: any, userId: string) {
    if (!this.access.isHrOrAdmin(actor)) throw new ForbiddenException('Only HR or an administrator can change leave.');
    if (!this.access.isAdmin(actor) && (actor?.id ?? actor?.sub) === userId) throw new ForbiddenException('You cannot change your own leave. Ask another HR person or an Admin.');
  }

  /**
   * Sets the leave left to a number, as adjustments that add or take the
   * difference: casual leave first, then emergency (an intern's monthly leave).
   * Saved only when the balance then reads exactly that number.
   */
  async setLeft(actor: any, userId: string, body: { year?: number | string; left?: string | number; reason?: string }) {
    this.mayChange(actor, userId);
    const year = this.cleanYear(body?.year);
    const text = String(body?.left ?? '').trim();
    const target = text === '0' ? 0 : toUnits(text);
    if (target === null || target === undefined || target < 0 || target > 366 * DAY_UNITS) throw new BadRequestException('Write the days left, such as 0, 5 or 6.5.');
    const reason = String(body?.reason ?? '').trim();
    if (reason.length < 5 || reason.length > 300) throw new BadRequestException('Write a short reason (5 to 300 characters).');
    const actorId = actor?.id ?? actor?.sub;
    const before = await this.prisma.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`leave-ledger:${userId}`}))`;
      const now = await this.personYear(userId, year, tx);
      if (!now) throw new BadRequestException('The attendance and leave rules do not cover this year.');
      const delta = target - now.left;
      if (!delta) return now.left;
      const today = this.tva.companyToday();
      const day = today > now.yearEnd ? now.yearEnd : today < now.yearStart ? now.yearStart : today;
      if (now.startsFrom && day <= now.startsFrom.date) throw new BadRequestException(`HR’s balance sheet decides the leave up to ${now.startsFrom.date}. Change it after that day.`);
      const parts: Array<[LeavePoolName, number]> = [];
      if (now.intern) parts.push(['MONTHLY', delta]);
      else if (delta > 0) parts.push(['CASUAL', delta]);
      else {
        const emergency = Math.min(-delta, Math.max(0, -delta - Math.max(0, now.pools.CASUAL.left)), Math.max(0, now.pools.EMERGENCY.left));
        if (-delta - emergency) parts.push(['CASUAL', delta + emergency]);
        if (emergency) parts.push(['EMERGENCY', -emergency]);
      }
      for (const [pool, units] of parts) {
        await tx.leaveLedgerEntry.create({
          data: {
            userId, financialYear: year, entryDate: new Date(`${day}T00:00:00.000Z`), kind: 'ADJUSTMENT', pool, units,
            lineKey: `ADJUSTMENT:${this.tva.now().getTime()}:${actorId}:${pool}`, reason, actorId, actorName: actor?.name ?? 'Unknown',
          },
        });
      }
      await this.syncIn(tx, userId, year);
      const after = (await this.personYear(userId, year, tx))!;
      if (after.left !== target) throw new BadRequestException(`The balance cannot be set to ${unitsText(target)}. Use “Add or take leave” in the leave record.`);
      return now.left;
    }, { timeout: 30_000 });
    this.events
      .log({ actorId, entityType: 'LeaveLedgerEntry', entityId: userId, action: 'LEAVE_ADJUSTED' as any, metadata: { userId, year, from: unitsText(before), to: unitsText(target), reason } })
      .catch(() => {});
    return { ok: true, before: unitsText(before), left: unitsText(target) };
  }

  cleanYear(year?: number | string): number {
    if (year === undefined || year === '' || year === null) return this.tva.financialYear().startYear;
    const n = Number(year);
    if (!Number.isInteger(n) || n < 2000 || n > 2100) throw new BadRequestException('year must be the year the financial year starts in, e.g. 2026');
    return n;
  }
}
