import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { AttendanceRulesService } from './attendance-rules.service';
import { DAY_UNITS, daysToUnits, isInternPerson, isUnpaidPerson, toUnits, unitsText, unitsToDays, type LeavePoolName } from './attendance-rules';
import { projectLedger, SALARY_KEY, USED_KEY, yearTotals, type LedgerDay, type LedgerInput, type LedgerResult } from './leave-ledger';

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
  /** Leave given and used for the whole year, as Leave balances shows them. */
  totals: { given: number; used: number; whole: boolean };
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
        select: { kind: true, days: true, asOfDate: true, givenDays: true, usedDays: true },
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
        off: r.status === 'WEEKLY_OFF' || r.status === 'HOLIDAY',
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
    const result = projectLedger(input);
    const units = (v: unknown) => (v === null || v === undefined ? null : daysToUnits(Number(v)));
    return {
      ...result,
      totals: yearTotals(result, sheet ? { given: units(sheet.givenDays), used: units(sheet.usedDays) } : null),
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
    // Fewer days used than were counted here (the rest was in HR's sheet): shown as a change by HR, not as days used below 0.
    const byHr = result.used < 0 ? result.usedByHr : 0;
    const pool = (p: { given: number; used: number; left: number }) => ({ given: unitsText(p.given), used: unitsText(p.used), left: unitsText(p.left) });
    return {
      active: true as const,
      year,
      from: result.yearStart,
      to: result.yearEnd,
      person: { id: userId, name: person?.name ?? '', employeeId: person?.employeeId ?? null, intern: result.intern, noSalary: result.noSalary, joinedOn: result.joinedOn },
      totals: {
        given: unitsText(result.given),
        adjusted: unitsText(result.adjusted - byHr),
        lapsed: unitsText(result.lapsed),
        used: unitsText(result.used - byHr),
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

  /** Adds or takes `units` of leave: casual first, then emergency (an intern's monthly leave). Casual takes what is left over. */
  private split(now: PersonLeaveYear, units: number): Array<[LeavePoolName, number]> {
    if (!units) return [];
    if (now.intern) return [['MONTHLY', units]];
    if (units > 0) return [['CASUAL', units]];
    const emergency = Math.min(Math.max(0, -units - Math.max(0, now.pools.CASUAL.left)), Math.max(0, now.pools.EMERGENCY.left));
    return ([['CASUAL', units + emergency], ['EMERGENCY', -emergency]] as Array<[LeavePoolName, number]>).filter(([, n]) => n);
  }

  /**
   * Sets the numbers of a person's row on Leave balances (owner, 29 Dec 2026):
   * leave given, leave used or the balance, and the days cut from salary. Each
   * is saved as HR's change on today's date, so the days stay as they are and
   * later days still count. Given less used is the balance: a new given or used
   * moves the balance, and a new balance moves used. All of it is saved, or
   * nothing. Without a number it only brings the stored lines up to date.
   */
  async setNumbers(actor: any, userId: string, body: { year?: number | string; given?: string | number; used?: string | number; left?: string | number; salary?: string | number; reason?: string }) {
    this.mayChange(actor, userId);
    const year = this.cleanYear(body?.year);
    const read = (value: unknown, name: string, below = false): number | null => {
      if (value === undefined || value === null) return null;
      const text = String(value).trim();
      const minus = below && text.startsWith('-');
      const units = toUnits(minus ? text.slice(1) : text);
      if (units === null || units > 366 * DAY_UNITS) throw new BadRequestException(`Write ${name} in days, such as 0, 5 or 6.5.`);
      return minus ? -units : units;
    };
    const want = { given: read(body?.given, 'Given'), used: read(body?.used, 'Used'), left: read(body?.left, 'Balance', true), salary: read(body?.salary, 'Salary Cut') };
    if (want.left !== null && want.used !== null) throw new BadRequestException('Change Used or Balance, not both: one follows from the other.');
    const why = String(body?.reason ?? '').trim();
    if (why.length > 300) throw new BadRequestException('The reason can be at most 300 characters.');
    const actorId = actor?.id ?? actor?.sub;
    const shown = (y: PersonLeaveYear) => ({ given: unitsText(y.totals.given), used: unitsText(y.totals.used), left: unitsText(y.left), salary: unitsText(y.unpaid) });
    const out = await this.prisma.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`leave-ledger:${userId}`}))`;
      const first = await this.personYear(userId, year, tx);
      if (!first) throw new BadRequestException('The attendance and leave rules do not cover this year.');
      if (want.salary !== null && first.noSalary) throw new BadRequestException('This person has no salary, so there is no salary cut to change.');
      const today = this.tva.companyToday();
      const day = today > first.yearEnd ? first.yearEnd : today < first.yearStart ? first.yearStart : today;
      let now = first;
      // Twice at most in practice: leave added today can also pay for a cut of today, which moves the numbers again.
      for (let turn = 0; ; turn++) {
        const given = want.given === null ? 0 : want.given - now.totals.given;
        let used = want.used === null ? 0 : want.used - now.totals.used;
        let extra = 0;
        if (want.left !== null) {
          used = now.left + given - want.left;
          // More left than was given: the rest is leave given.
          if (want.given === null && now.totals.used + used < 0) { extra = -(now.totals.used + used); used += extra; }
        }
        const salary = want.salary === null ? 0 : want.salary - now.unpaid;
        if (!given && !used && !extra && !salary) break;
        if (first.startsFrom && day <= first.startsFrom.date) throw new BadRequestException(`HR’s balance sheet decides the leave up to ${first.startsFrom.date}. Change it after that day.`);
        if (turn === 4) {
          throw new BadRequestException(want.salary !== null && salary
            ? `Salary Cut cannot be set to ${unitsText(want.salary)}. Months already sent to Finance do not change, and a day is cut once at most.`
            : 'These numbers cannot be saved together. Change one at a time, or use “Add or take leave” in the leave record.');
        }
        const from = shown(now);
        const text = (name: string, a: string, b: number) => why || `${name} changed from ${a} to ${unitsText(b)} on Leave balances`;
        const add = async (key: string, units: number, reason: string) => {
          for (const [pool, part] of key === SALARY_KEY ? [[null, units] as const] : this.split(now, units)) {
            if (!part) continue;
            await tx.leaveLedgerEntry.create({
              data: {
                userId, financialYear: year, entryDate: new Date(`${day}T00:00:00.000Z`), kind: 'ADJUSTMENT', pool, units: part,
                lineKey: `${key}${this.tva.now().getTime()}:${turn}:${actorId}:${pool ?? 'SALARY'}`, reason, actorId, actorName: actor?.name ?? 'Unknown',
              },
            });
          }
        };
        if (given + extra) await add('ADJUSTMENT:', given + extra, want.given === null ? text('Balance', from.left, want.left!) : text('Given', from.given, want.given));
        if (given + extra && used) now = (await this.personYear(userId, year, tx))!;
        if (used) await add(USED_KEY, -used, want.used === null ? text('Balance', from.left, want.left!) : text('Used', from.used, want.used));
        if (salary) await this.openDaysForSalary(tx, userId, now, day, salary);
        if (salary) await add(SALARY_KEY, salary, text('Salary Cut', from.salary, want.salary!));
        now = (await this.personYear(userId, year, tx))!;
      }
      await this.syncIn(tx, userId, year);
      return { before: shown(first), after: shown(now) };
    }, { timeout: 30_000 });
    if (JSON.stringify(out.before) !== JSON.stringify(out.after)) {
      this.events
        .log({ actorId, entityType: 'LeaveLedgerEntry', entityId: userId, action: 'LEAVE_ADJUSTED' as any, metadata: { userId, year, from: out.before, to: out.after, reason: why || null } })
        .catch(() => {});
    }
    return { ok: true, ...out };
  }

  /**
   * A day from before the rules keeps the salary cut it was stored with, so a
   * change of the cut could not reach it. The newest of them that the change
   * needs get that same cut as their rule amount, straight from salary: the
   * numbers stay what they are, and the ledger may now change them. Days with
   * leave on them, and days of closed months, are left alone.
   */
  private async openDaysForSalary(tx: any, userId: string, now: PersonLeaveYear, until: string, salary: number) {
    const after = now.startsFrom && now.startsFrom.date > now.yearStart ? now.startsFrom.date : null;
    const [rows, closes] = await Promise.all([
      tx.dailyAttendance.findMany({
        where: { userId, date: { ...(after ? { gt: new Date(`${after}T00:00:00.000Z`) } : { gte: new Date(`${now.yearStart}T00:00:00.000Z`) }), lte: new Date(`${until}T00:00:00.000Z`) } },
        select: { id: true, date: true, status: true, cutUnits: true, leaveDeducted: true, lwpDeducted: true },
        orderBy: { date: 'desc' },
      }),
      tx.attendanceMonthClose.findMany({ where: { status: { in: ['FINALIZED', 'SENT'] } }, select: { month: true } }),
    ]);
    const closed = new Set(closes.map((c: any) => c.month));
    let rest = Math.abs(salary);
    for (const row of rows) {
      if (rest <= 0) break;
      if (closed.has(iso(row.date)!.slice(0, 7))) continue;
      const split = now.days.get(row.id)!;
      const room = salary < 0 ? split.unpaidUnits : row.status === 'WEEKLY_OFF' || row.status === 'HOLIDAY' ? 0 : Math.max(0, DAY_UNITS - split.leaveUnits - split.unpaidUnits);
      if (!room) continue;
      if (row.cutUnits === null) {
        if (daysToUnits(row.leaveDeducted)) continue;
        await tx.dailyAttendance.update({ where: { id: row.id }, data: { cutUnits: daysToUnits(row.lwpDeducted), cutLeaveEligible: false } });
      }
      rest -= room;
    }
  }

  cleanYear(year?: number | string): number {
    if (year === undefined || year === '' || year === null) return this.tva.financialYear().startYear;
    const n = Number(year);
    if (!Number.isInteger(n) || n < 2000 || n > 2100) throw new BadRequestException('year must be the year the financial year starts in, e.g. 2026');
    return n;
  }
}
