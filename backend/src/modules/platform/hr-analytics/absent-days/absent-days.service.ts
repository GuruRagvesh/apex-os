/**
 * HR Management -> Attendance -> "Absent days to check".
 *
 * Apex's data is confirmed up to a cut-off day per person: the day their
 * leave balance was counted on (balance sheet import) or the last day of an
 * applied attendance import, whichever is later. People with neither use the
 * company's latest cut-off. After that day, every working day Apex recorded as
 * absent (ABSENT, or LWP from the three-day rule) with no leave behind it is
 * listed for HR to answer:
 *
 *   LEAVE   an approved leave request is added for the day (paid from the
 *           person's balance while it lasts, else unpaid) and the day is
 *           re-evaluated through the ordinary correction path, so it reads as
 *           leave everywhere;
 *   ABSENT  the day stays absent (unpaid). Can be undone.
 *
 * HR to review: days whose leave was approved too late to change them (month
 * closed for payroll). They are listed whatever the cut-off, change nothing by
 * themselves, and leave the list when HR keeps the day as recorded.
 *
 * HR, Admin and Super Admin answer. Team leads and managers see their own
 * people's days (the HR Management scope) and cannot answer.
 */
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { HrAccessService } from '../hr-access.service';
import { HrScopeService } from '../hr-scope.service';
import { DailyAttendanceEvaluatorService } from '../../attendance/evaluation/daily-attendance-evaluator.service';
import { OperationalAction } from '../../../../common/services/event-logger.service';
import { buildCorrectionRecord } from '../../attendance/regularization/correction-proposal';
import { LeaveSettlementService } from '../../../operations/leave/leave-settlement.service';
import { LeaveBalanceService } from '../../../operations/leave/leave-balance.service';
import { absentDayText, laterDay, nextDay, type CutOffs } from './absent-days.rules';
import { employedFrom } from '../../../../common/utils/employed-from';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** How far back the list looks at most. */
const MAX_DAYS_BACK = 120;
/** Days answered in one go at most. */
const MAX_ITEMS = 100;

export interface AbsentDayRow {
  userId: string;
  name: string;
  employeeId: string | null;
  department: string | null;
  date: string;
  /** What Apex recorded: ABSENT, or LWP from the three-day unreported rule. */
  status: string;
  why: string;
  /** Paid leave days left now (may be below 0); null when no policy or balance. */
  paidLeft: number | null;
  /** Set when the day can no longer be turned into leave here (month closed). */
  blocked: string | null;
  /** HR to review: leave was approved for this day but the day could not follow (month closed). */
  review?: boolean;
}

export interface AbsentDayAnswer {
  id: string;
  userId: string;
  name: string;
  employeeId: string | null;
  date: string;
  decision: 'LEAVE' | 'ABSENT';
  leaveType: string | null;
  paidDays: number | null;
  unpaidDays: number | null;
  note: string | null;
  by: string;
  at: string;
  canUndo: boolean;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

@Injectable()
export class AbsentDaysService {
  private readonly logger = new Logger(AbsentDaysService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly policy: AccessPolicyService,
    private readonly hrAccess: HrAccessService,
    private readonly scopes: HrScopeService,
    private readonly evaluator: DailyAttendanceEvaluatorService,
    private readonly settlement: LeaveSettlementService,
    private readonly balances: LeaveBalanceService,
  ) {}

  private mayDecide(actor: any) {
    if (!this.policy.isHrOrAdmin(actor)) throw new ForbiddenException('Only HR, Admin or Super Admin can answer absent days.');
  }

  /**
   * The last confirmed day per person, and the company's latest. Always read
   * for the whole company, so a name search never changes where the list starts.
   */
  async cutOffs(): Promise<CutOffs> {
    const perUser = new Map<string, string>();
    const take = (userId: string, day: string | null) => {
      if (day) perUser.set(userId, laterDay(perUser.get(userId) ?? null, day)!);
    };
    const balances: Array<{ userId: string; asOfDate: Date | null }> = await (this.prisma as any).employeeLeaveBalance
      ?.findMany({ where: { kind: 'LEFT_ON_DATE', asOfDate: { not: null } }, select: { userId: true, asOfDate: true } })
      .catch(() => []) ?? [];
    for (const b of balances) take(b.userId, b.asOfDate ? iso(b.asOfDate) : null);
    const imported = await this.prisma.attendanceImportRow
      .groupBy({ by: ['userId'], where: { userId: { not: null }, applyState: 'APPLIED' as any }, _max: { businessDate: true } })
      .catch(() => [] as any[]);
    for (const r of imported as any[]) if (r.userId) take(r.userId, r._max?.businessDate ? iso(r._max.businessDate) : null);
    let company: string | null = null;
    for (const d of perUser.values()) company = laterDay(company, d);
    return { perUser, company };
  }

  private addDays(day: string, n: number) {
    const d = asDate(day);
    d.setUTCDate(d.getUTCDate() + n);
    return iso(d);
  }

  /** Paid leave left now, per person (allocation minus approved paid days); may be below 0. */
  private async paidLeft(userIds: string[]): Promise<Map<string, number | null>> {
    const year = this.tva.financialYear().startYear;
    const out = new Map<string, number | null>();
    for (let i = 0; i < userIds.length; i += 8) {
      await Promise.all(userIds.slice(i, i + 8).map(async (id) => {
        const b = await this.balances.getLeaveBalance(id, year).catch(() => null);
        out.set(id, b && b.allocation !== null ? Math.round((b.allocation - (b.approved ?? 0)) * 100) / 100 : null);
      }));
    }
    return out;
  }

  async list(viewer: any, query: { search?: string; departmentId?: string } = {}) {
    const scope = await this.hrAccess.assertTab(viewer, 'attendance');
    const q = query.search?.trim();
    const people = await this.prisma.user.findMany({
      where: {
        AND: [
          this.scopes.userWhere(scope) as any,
          { isSystemAccount: false },
          ...(q ? [{ OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { employeeId: { contains: q, mode: 'insensitive' as const } }] }] : []),
          ...(query.departmentId ? [{ departmentId: query.departmentId === 'none' ? null : query.departmentId }] : []),
        ],
      },
      select: { id: true, name: true, employeeId: true, joiningDate: true, internshipStartedOn: true, lastWorkingDate: true, isActive: true, department: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });
    const ids = people.map((p) => p.id);
    const cut = await this.cutOffs();
    const today = this.tva.companyToday();
    const yesterday = this.addDays(today, -1);
    const can = { decide: this.policy.isHrOrAdmin(viewer) };
    const empty = { startsAfter: cut.company, today, can, open: [] as AbsentDayRow[], answered: [] as AbsentDayAnswer[] };
    if (!ids.length) return empty;

    const floor = this.addDays(today, -MAX_DAYS_BACK);
    const earliestCut = ids.map((id) => cut.perUser.get(id) ?? cut.company).sort()[0];
    // No import yet: no ordinary days, only the ones waiting for HR's review.
    const from = earliestCut ? laterDay(nextDay(earliestCut), floor)! : today;
    const review = await this.reviewDays(ids);
    if (from > yesterday && !review.size) return empty;
    const answersFrom = [floor, ...[...review.values()].map((r) => r.date)].sort()[0];

    const [days, answers, closes] = await Promise.all([
      this.prisma.dailyAttendance.findMany({
        where: { userId: { in: ids }, date: { gte: asDate(from), lte: asDate(yesterday) }, status: { in: ['ABSENT', 'LWP'] as any }, leaveRequestId: null },
        select: { userId: true, date: true, status: true, calculationReason: true },
        orderBy: [{ date: 'desc' }],
      }),
      (this.prisma as any).absentDayCheck.findMany({
        where: { userId: { in: ids }, businessDate: { gte: asDate(answersFrom) } },
        orderBy: [{ businessDate: 'desc' }],
      }).catch((error: any) => {
        if (error?.code === 'P2021') throw new BadRequestException('Absent days need the absent_day_checks migration first.');
        throw error;
      }) as Promise<any[]>,
      this.prisma.attendanceMonthClose.findMany({ select: { month: true, status: true } }),
    ]);
    const byId = new Map(people.map((p) => [p.id, p]));
    // Someone deactivated without a last working day: their last day with a punch stands for it.
    const undated = people.filter((p) => p.isActive === false && !p.lastWorkingDate).map((p) => p.id);
    const lastPunch = new Map((undated.length
      ? await this.prisma.dailyAttendance.groupBy({ by: ['userId'], where: { userId: { in: undated }, punchInAt: { not: null } }, _max: { date: true } })
      : []).map((g) => [g.userId, g._max.date]));
    const answeredAt = new Map<string, Date>(answers.map((a) => [`${a.userId}|${iso(a.businessDate)}`, a.decidedAt]));
    const sentMonths = new Set(closes.filter((c) => c.status === 'SENT').map((c) => c.month));

    const open: AbsentDayRow[] = [];
    for (const [key, r] of review) {
      const p = byId.get(r.userId)!;
      // An answer given before the leave was approved does not settle it.
      const answer = answeredAt.get(key);
      if (answer && answer >= r.at) continue;
      open.push({ userId: p.id, name: p.name, employeeId: p.employeeId, department: p.department?.name ?? null, date: r.date, status: r.status, why: 'Leave approved after the day was recorded', paidLeft: null, blocked: r.blocked, review: true });
    }
    for (const d of days) {
      const p = byId.get(d.userId);
      if (!p || review.has(`${d.userId}|${iso(d.date)}`)) continue;
      const date = iso(d.date);
      const cutOff = cut.perUser.get(d.userId) ?? cut.company;
      if (!cutOff || date <= cutOff) continue;
      const start = employedFrom(p);
      if (start && date < iso(start)) continue;
      const lastDay = p.lastWorkingDate ?? lastPunch.get(p.id);
      if (lastDay ? date > iso(lastDay) : p.isActive === false) continue;
      if (answeredAt.has(`${d.userId}|${date}`)) continue;
      open.push({
        userId: p.id,
        name: p.name,
        employeeId: p.employeeId,
        department: p.department?.name ?? null,
        date,
        status: String(d.status),
        why: absentDayText(String(d.status), d.calculationReason ? String(d.calculationReason) : null),
        paidLeft: null,
        blocked: sentMonths.has(date.slice(0, 7)) ? 'This month was sent to Finance.' : null,
      });
    }
    open.sort((a, b) => b.date.localeCompare(a.date));
    const left = await this.paidLeft([...new Set(open.map((r) => r.userId))]);
    for (const r of open) r.paidLeft = left.get(r.userId) ?? null;

    const answered: AbsentDayAnswer[] = answers
      .filter((a) => byId.has(a.userId))
      .map((a) => ({
        id: a.id,
        userId: a.userId,
        name: byId.get(a.userId)!.name,
        employeeId: byId.get(a.userId)!.employeeId,
        date: iso(a.businessDate),
        decision: a.decision,
        leaveType: a.leaveType ?? null,
        paidDays: a.paidDays ?? null,
        unpaidDays: a.unpaidDays ?? null,
        note: a.note ?? null,
        by: a.actorName,
        at: a.decidedAt.toISOString(),
        canUndo: can.decide && a.decision === 'ABSENT',
      }));
    return { startsAfter: cut.company, today, can, open, answered };
  }

  /** Days put aside when leave was approved, still as they were, with that leave still approved. Key: user|date. */
  private async reviewDays(userIds: string[]) {
    const out = new Map<string, { userId: string; date: string; status: string; at: Date; blocked: string }>();
    const events = await this.prisma.operationalEvent.findMany({
      where: { entityType: 'DailyAttendance', action: OperationalAction.ATTENDANCE_LEAVE_HR_REVIEW },
      select: { entityId: true, metadata: true, timestamp: true },
      orderBy: { timestamp: 'asc' },
    });
    if (!events.length) return out;
    const leaveOf = (e: { metadata: unknown }) => (e.metadata as any)?.leaveRequestId as string;
    const [days, leaves] = await Promise.all([
      this.prisma.dailyAttendance.findMany({
        where: { id: { in: events.map((e) => e.entityId) }, userId: { in: userIds }, status: { in: ['ABSENT', 'LWP', 'HALF_DAY'] }, leaveRequestId: null },
        select: { id: true, userId: true, date: true, status: true },
      }),
      this.prisma.leaveRequest.findMany({ where: { id: { in: events.map(leaveOf) }, status: 'APPROVED' }, select: { id: true } }),
    ]);
    const byDay = new Map(days.map((d) => [d.id, d]));
    const approved = new Set(leaves.map((l) => l.id));
    for (const e of events) {
      const d = byDay.get(e.entityId);
      if (!d || !approved.has(leaveOf(e))) continue;
      const closed = (e.metadata as any)?.reason === 'MONTH_CLOSED';
      out.set(`${d.userId}|${iso(d.date)}`, { userId: d.userId, date: iso(d.date), status: String(d.status), at: e.timestamp, blocked: closed ? 'The month was already closed for payroll, so nothing was changed.' : 'The day could not be updated, so nothing was changed.' });
    }
    return out;
  }

  /** HR answers one or more absent days. Each day is done on its own; one failing does not stop the rest. */
  async decide(actor: any, body: { items?: Array<{ userId?: string; date?: string }>; decision?: string; leaveType?: string; note?: string }) {
    this.mayDecide(actor);
    const decision = body?.decision === 'LEAVE' ? 'LEAVE' : body?.decision === 'ABSENT' ? 'ABSENT' : null;
    if (!decision) throw new BadRequestException('decision must be LEAVE or ABSENT');
    const paid = body.leaveType === 'UNPAID' ? false : true;
    if (decision === 'LEAVE' && body.leaveType && !['PAID', 'UNPAID'].includes(body.leaveType)) throw new BadRequestException('leaveType must be PAID or UNPAID');
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) throw new BadRequestException('Pick at least one day.');
    if (items.length > MAX_ITEMS) throw new BadRequestException(`At most ${MAX_ITEMS} days at once.`);
    for (const it of items) {
      if (typeof it?.userId !== 'string' || !it.userId || it.userId.length > 64) throw new BadRequestException('Each day needs a person.');
      if (typeof it.date !== 'string' || !DATE_RE.test(it.date)) throw new BadRequestException('Dates must be yyyy-MM-dd.');
    }

    const results: Array<{ userId: string; date: string; ok: boolean; message: string; paidDays?: number | null; unpaidDays?: number | null }> = [];
    for (const it of items) {
      try {
        const out = await this.decideOne(actor, it.userId!, it.date!, decision, paid, note);
        results.push({ userId: it.userId!, date: it.date!, ok: true, ...out });
      } catch (error: any) {
        results.push({ userId: it.userId!, date: it.date!, ok: false, message: error?.response?.message ?? error?.message ?? 'Could not be saved.' });
      }
    }
    return { done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  private async decideOne(actor: any, userId: string, date: string, decision: 'LEAVE' | 'ABSENT', paid: boolean, note: string) {
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!person) throw new NotFoundException('That person is not in Apex.');
    const day = await this.prisma.dailyAttendance.findUnique({ where: { userId_date: { userId, date: asDate(date) } }, select: { status: true, leaveRequestId: true } });
    const review = decision === 'ABSENT' ? (await this.reviewDays([userId])).get(`${userId}|${date}`) : undefined;
    if (!review && (!day || !['ABSENT', 'LWP'].includes(String(day.status)) || day.leaveRequestId)) throw new BadRequestException('This day is no longer absent.');
    const table = (this.prisma as any).absentDayCheck;
    const earlier = await table.findUnique({ where: { userId_businessDate: { userId, businessDate: asDate(date) } } });
    if (earlier && !(review && earlier.decidedAt < review.at)) throw new BadRequestException(`Already answered by ${earlier.actorName}.`);
    const actorName = actor?.name ?? 'Unknown';

    if (decision === 'ABSENT') {
      const answer = { decision, note: note || (review ? 'Kept as recorded; leave was approved too late to change the day' : null), actorId: actor.id, actorName: actorName };
      if (earlier) await table.update({ where: { id: earlier.id }, data: { ...answer, decidedAt: this.tva.now() } });
      else await table.create({ data: { userId, businessDate: asDate(date), ...answer } });
      return { message: review ? 'Kept as recorded.' : 'Kept as absent.' };
    }

    const close = await this.prisma.attendanceMonthClose.findUnique({ where: { month: date.slice(0, 7) }, select: { status: true } });
    if (close?.status === 'SENT') throw new BadRequestException('This month was sent to Finance; it cannot change here.');
    const start = asDate(date);
    const overlapping = await this.prisma.leaveRequest.count({ where: { userId, status: { in: ['PENDING', 'APPROVED'] as any }, startDate: { lte: start }, endDate: { gte: start } } });
    if (overlapping) throw new BadRequestException('A leave request already covers this day.');

    // 1. The leave request, approved by HR at once and settled against the balance.
    const created = await this.prisma.leaveRequest.create({
      data: {
        userId,
        type: paid ? 'ANNUAL' : 'UNPAID',
        startDate: start.toISOString(),
        endDate: start.toISOString(),
        reason: note || 'Absent day marked as leave by HR',
        status: 'PENDING',
        approvalStage: 'HR_REVIEW',
        submissionMode: 'STANDARD',
        isLateSubmission: true,
      } as any,
    });
    let settled: { paidDays: number | null; unpaidDays: number | null };
    try {
      const { settlement } = await this.settlement.settleAndApprove({ leaveId: created.id, hrApproverId: actor.id });
      settled = { paidDays: settlement?.paidDays ?? null, unpaidDays: settlement?.unpaidDays ?? null };
      // 2. The day itself, through the one path allowed to revise a finalized day, and HR's answer.
      await this.prisma.$transaction(async (tx: any) => {
        const official = await tx.dailyAttendance.findUnique({ where: { userId_date: { userId, date: start } } });
        const correction = await tx.attendanceRegularization.create({
          data: {
            ...(buildCorrectionRecord({
              userId,
              date: start,
              proposal: { punchInAt: null, punchOutAt: null, proposedStatus: null, reason: 'Absent day marked as leave by HR' } as any,
              official,
              entrySource: 'MANUAL_RECOVERY',
              requestType: 'MISSING_PUNCH',
              createdById: actor.id,
              actorRoleAtEntry: 'HR',
              recoveryReason: 'OTHER',
            }) as any),
            status: 'HR_APPROVED',
            hrApproverId: actor.id,
            hrDecisionAt: this.tva.now(),
          },
        });
        await this.evaluator.reviseForApprovedCorrection(tx, userId, date, correction.id, { authority: 'INDIVIDUAL_REVIEW' });
        await tx.absentDayCheck.create({
          data: { userId, businessDate: start, decision: 'LEAVE', leaveRequestId: created.id, leaveType: paid ? 'ANNUAL' : 'UNPAID', paidDays: settled.paidDays, unpaidDays: settled.unpaidDays, note: note || null, actorId: actor.id, actorName: actorName },
        });
      }, { timeout: 30_000 });
    } catch (error) {
      // The day could not follow: the leave is withdrawn so nothing is half done.
      await this.prisma.leaveRequest.update({ where: { id: created.id }, data: { status: 'CANCELLED' as any } }).catch((e: any) => this.logger.warn(`Could not withdraw leave ${created.id}: ${e?.message ?? e}`));
      throw error;
    }
    const message = settled.unpaidDays && settled.paidDays ? `Leave: ${settled.paidDays} paid, ${settled.unpaidDays} unpaid.` : settled.unpaidDays ? 'Leave: unpaid (no paid leave left).' : paid ? 'Leave: paid.' : 'Leave: unpaid.';
    return { message, ...settled };
  }

  /** Takes back an ABSENT answer; the day is listed again. LEAVE answers are changed from the leave request. */
  async undo(actor: any, id: string) {
    this.mayDecide(actor);
    const table = (this.prisma as any).absentDayCheck;
    const row = await table.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('That answer is not there any more.');
    if (row.decision !== 'ABSENT') throw new BadRequestException('A day marked as leave is changed from its leave request.');
    await table.delete({ where: { id } });
    return { ok: true };
  }
}
