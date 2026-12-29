/**
 * HR Management -> Attendance: Edit and Delete in the Monthly and Daily registers.
 *
 * Every number of the registers is counted from days, so nothing here stores a
 * number: it changes the days behind it. Each change is a dated correction
 * (who, when, why) applied through the one path allowed to revise an official
 * day, so the registers, the person's calendar, leave, payroll and the reports
 * all follow. Punches are never changed or removed, and a change can be undone.
 *
 * HR, Admin and Super Admin, never for their own days. A month already sent to
 * Finance is refused. All the days of one call are saved together or not at all.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { OperationalAction } from '../../../../common/services/event-logger.service';
import { DailyAttendanceEvaluatorService } from '../../attendance/evaluation/daily-attendance-evaluator.service';
import { MonthlyAttendanceReportService } from '../../attendance/console/export/monthly-attendance-report.service';
import { AttendanceRulesService } from '../../attendance/rules/attendance-rules.service';
import { buildCorrectionRecord, REGISTER_EDIT, REGISTER_EDIT_TIMES, validateCorrectionProposal } from '../../attendance/regularization/correction-proposal';
import { HrAccessService } from '../hr-access.service';
import { HrScopeService } from '../hr-scope.service';
import { dayCodeOf, leaveSplit } from '../attendance/hr-attendance.compute';
import type { DayCode } from '../attendance/hr-attendance.types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_DAYS = 31;
const MIN_REASON = 5;
const TRANSACTION = { timeout: 90_000, maxWait: 10_000 };

/** What HR can make a day, the status stored for it, and the outcomes that mean it worked. */
const CHOICES = {
  PRESENT: { status: 'PRESENT', becomes: ['PRESENT', 'LATE', 'LATE_EXEMPTED', 'HALF_DAY'] },
  /** Present, and the late arrival or short hours do not count. */
  EXCUSED: { status: 'LATE_EXEMPTED', becomes: ['LATE_EXEMPTED', 'PRESENT'] },
  HALF_DAY: { status: 'HALF_DAY', becomes: ['HALF_DAY'] },
  LEAVE: { status: 'LEAVE', becomes: ['LEAVE'] },
  UNPAID: { status: 'LWP', becomes: ['LWP'] },
  ABSENT: { status: 'ABSENT', becomes: ['ABSENT'] },
  WEEKLY_OFF: { status: 'WEEKLY_OFF', becomes: ['WEEKLY_OFF', 'HOLIDAY'] },
  HOLIDAY: { status: 'HOLIDAY', becomes: ['HOLIDAY', 'WEEKLY_OFF'] },
  /** Cleared: nobody has decided the day, so nothing is paid, cut or counted. A day off stays a day off. */
  CLEAR: { status: 'MISSING_PUNCH', becomes: ['MISSING_PUNCH', 'WEEKLY_OFF', 'HOLIDAY'] },
} as const;
export type RegisterChoice = keyof typeof CHOICES;

/** The numbers of the Monthly register a day is counted in. */
export type RegisterNumber =
  | 'workingDays' | 'present' | 'halfDays' | 'paidLeave' | 'unpaidLeave' | 'noShow' | 'holidays' | 'weeklyOffs' | 'lateDays' | 'shortDays' | 'unresolved' | 'attendancePct';

export interface RegisterEditDay {
  date: string;
  code: DayCode;
  /** The report's words for the day: "Present", "Late", "Short Hours"… */
  status: string;
  in: string | null;
  out: string | null;
  counts: RegisterNumber[];
  /** Set by HR in a register: who, when and why. It can be undone. */
  edited: { by: string; at: string; reason: string } | null;
}

export interface RegisterEditMonth {
  userId: string;
  name: string;
  month: string;
  canEdit: boolean;
  /** Why not, when it cannot be edited. */
  blocked: string | null;
  days: RegisterEditDay[];
}

type Values = Record<string, any>;
const n = (v: unknown) => (typeof v === 'number' ? v : 0);

/** The numbers one report day is counted in: the same columns the register adds up. */
export function countedIn(v: Values): RegisterNumber[] {
  const s = String(v.attendanceStatus);
  const leave = leaveSplit(v as any);
  const worked = s === 'Holiday Worked';
  const out: Array<[RegisterNumber, boolean]> = [
    ['workingDays', v.schedule === 'Scheduled Workday'],
    ['present', n(v.present) > 0 || worked],
    ['halfDays', n(v.halfDay) > 0],
    ['paidLeave', leave.paid > 0],
    ['unpaidLeave', leave.unpaid > 0],
    ['noShow', n(v.absent) > 0],
    ['holidays', v.schedule === 'Holiday' && (s === 'Holiday' || worked)],
    ['weeklyOffs', v.schedule === 'Weekly Off' && (s === 'Weekly Off' || worked)],
    ['lateDays', v.lateArrival === 'Yes'],
    ['shortDays', typeof v.nineHourCompletion === 'string' && v.nineHourCompletion.startsWith('Shortfall')],
    ['unresolved', s === 'Needs Review / Unresolved'],
    ['attendancePct', n(v.present) + n(v.absent) + n(v.halfDay) > 0],
  ];
  return out.filter(([, yes]) => yes).map(([key]) => key);
}

const asDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const longDate = (d: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).format(asDate(d));

@Injectable()
export class RegisterEditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: HrAccessService,
    private readonly scopes: HrScopeService,
    private readonly report: MonthlyAttendanceReportService,
    private readonly evaluator: DailyAttendanceEvaluatorService,
    private readonly rules: AttendanceRulesService,
  ) {}

  /** One person's month, day by day, with the numbers each day is counted in. */
  async month(actor: any, userId: string, month: string): Promise<RegisterEditMonth> {
    const { scope, person } = await this.person(actor, userId);
    if (!MONTH_RE.test(month ?? '') || month > this.tva.companyToday().slice(0, 7)) throw new BadRequestException('month must be yyyy-MM and not after this month.');
    const [report, close, edits] = await Promise.all([
      this.report.buildForPopulation(month, [userId], scope.kind as 'COMPANY' | 'TEAM'),
      this.prisma.attendanceMonthClose.findUnique({ where: { month }, select: { status: true } }),
      this.prisma.attendanceRegularization.findMany({
        where: { userId, actorRoleAtEntry: REGISTER_EDIT, date: { gte: asDate(`${month}-01`), lt: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)) } },
        orderBy: { hrDecisionAt: 'asc' },
        select: { id: true, date: true, reason: true, hrDecisionAt: true, createdBy: { select: { name: true } } },
      }),
    ]);
    const current = new Set(
      (await this.prisma.dailyAttendance.findMany({ where: { userId, lastRegularizationId: { in: edits.map((e) => e.id) } }, select: { lastRegularizationId: true } })).map((d) => d.lastRegularizationId),
    );
    const editOf = new Map(edits.filter((e) => current.has(e.id)).map((e) => [iso(e.date), e]));
    const blocked =
      scope.kind !== 'COMPANY' ? 'Only HR or an administrator can change attendance.'
      : this.idOf(actor) === userId ? 'You cannot change your own attendance.'
      : close?.status === 'SENT' ? 'This month was sent to Finance, so it cannot change.'
      : null;
    return {
      userId,
      name: person.name,
      month,
      canEdit: blocked === null,
      blocked,
      days: report.dailyRows
        .filter((r) => r.userId === userId)
        .map((r) => {
          const edit = editOf.get(r.businessDate);
          return {
            date: r.businessDate,
            code: dayCodeOf(r.values.attendanceStatus),
            status: String(r.values.attendanceStatus ?? ''),
            in: (r.values.punchIn as string) || null,
            out: (r.values.punchOut as string) || null,
            counts: countedIn(r.values),
            edited: edit ? { by: edit.createdBy?.name ?? 'HR', at: edit.hrDecisionAt!.toISOString(), reason: edit.reason } : null,
          };
        }),
    };
  }

  /** Makes each day what HR chose. */
  async change(actor: any, userId: string, body: { dates?: unknown; to?: unknown; in?: unknown; out?: unknown; reason?: unknown }) {
    const actorId = await this.mayEdit(actor, userId);
    const dates = this.dates(body?.dates);
    const to = String(body?.to ?? '') as RegisterChoice;
    if (!Object.prototype.hasOwnProperty.call(CHOICES, to)) throw new BadRequestException('Choose what the day should be.');
    const choice = CHOICES[to];
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < MIN_REASON || reason.length > 300) throw new BadRequestException(`Write a short reason (${MIN_REASON} to 300 characters).`);
    const timed = to === 'PRESENT' || to === 'EXCUSED' || to === 'HALF_DAY';
    const [punchIn, punchOut] = [body?.in, body?.out].map((t) => {
      if (t === undefined || t === null || t === '') return null;
      if (!timed) throw new BadRequestException('Punch times go only with a day worked.');
      if (typeof t !== 'string' || !TIME_RE.test(t)) throw new BadRequestException('Write times as HH:mm.');
      return t;
    });

    if (to === 'LEAVE' || to === 'UNPAID') {
      for (const date of dates) {
        if (!(await this.rules.rulesOn(date))) throw new BadRequestException(`The leave rules do not cover ${longDate(date)}, so leave needs a leave request for that day.`);
      }
    }

    await this.prisma.$transaction(async (tx: any) => {
      for (const [i, date] of dates.entries()) {
        const official = await tx.dailyAttendance.findUnique({ where: { userId_date: { userId, date: asDate(date) } } });
        const proposal = {
          // Times HR did not write stay as they are, imported ones included.
          punchInAt: punchIn ? this.tva.companyInstantAt(date, punchIn) : timed ? official?.punchInAt ?? null : null,
          punchOutAt: punchOut ? this.tva.companyInstantAt(date, punchOut) : timed ? official?.punchOutAt ?? null : null,
          proposedStatus: choice.status as string,
          reason,
        };
        const [problem] = validateCorrectionProposal(proposal, official, { minReasonLength: MIN_REASON, correctExisting: true, formatTime: (at) => this.clock(at) });
        if (problem) throw new BadRequestException(problem.message);
        const record = buildCorrectionRecord({
          userId, date: asDate(date), proposal, official, entrySource: 'MANUAL_RECOVERY', requestType: punchIn || punchOut ? REGISTER_EDIT_TIMES : 'OTHER',
          createdById: actorId, actorRoleAtEntry: REGISTER_EDIT, recoveryReason: 'OTHER',
        });
        const correction = await tx.attendanceRegularization.create({
          data: {
            ...(record as any),
            // Undo takes the day away again when there was none.
            basedOnFingerprint: official ? record.basedOnFingerprint : NO_DAY,
            status: 'HR_APPROVED', hrApproverId: actorId, hrDecisionAt: this.tva.now(),
          },
        });
        const revision = await this.evaluator.reviseForApprovedCorrection(tx, userId, date, correction.id, { authority: 'INDIVIDUAL_REVIEW', skipLedger: !this.lastOfYear(dates, i) });
        if (!(choice.becomes as readonly string[]).includes(revision.after.status)) {
          const off = revision.after.status === 'WEEKLY_OFF' || revision.after.status === 'HOLIDAY';
          throw new ConflictException(off ? `${longDate(date)} is a day off in the company calendar. It can only be set to Present.` : `${longDate(date)} could not be changed: an approved leave request decides it.`);
        }
        await this.audit(tx, actorId, date, revision.before, revision.after, { regularizationId: correction.id, to, reason, source: REGISTER_EDIT });
      }
    }, TRANSACTION);
    return { changed: dates.length };
  }

  /** Takes back the last register edit of each day: the day is what it was before it. */
  async undo(actor: any, userId: string, body: { dates?: unknown }) {
    const actorId = await this.mayEdit(actor, userId);
    const dates = this.dates(body?.dates);
    await this.prisma.$transaction(async (tx: any) => {
      for (const date of dates) {
        const where = { userId_date: { userId, date: asDate(date) } };
        const day = await tx.dailyAttendance.findUnique({ where });
        const edit = day?.lastRegularizationId
          ? await tx.attendanceRegularization.findFirst({ where: { id: day.lastRegularizationId, userId, actorRoleAtEntry: REGISTER_EDIT } })
          : null;
        if (!edit) throw new ConflictException(`${longDate(date)} was changed again since, so this edit cannot be undone.`);
        await tx.attendanceRegularization.delete({ where: { id: edit.id } });
        const earlier = await tx.attendanceRegularization.findFirst({
          where: { userId, date: asDate(date), OR: [{ status: 'HR_APPROVED', hrDecisionAt: { not: null } }, { status: 'APPROVED', applicationStatus: 'APPLIED', decidedAt: { not: null } }] },
          orderBy: [{ hrDecisionAt: { sort: 'desc', nulls: 'last' } }, { decidedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
          select: { id: true },
        });
        // The same gate and evaluator as the edit; a day that did not exist before goes away after it.
        const revision = await this.evaluator.reviseForApprovedCorrection(tx, userId, date, earlier?.id ?? null, { authority: 'INDIVIDUAL_REVIEW', skipLedger: true });
        const removed = edit.basedOnFingerprint === NO_DAY && !earlier;
        const kept = removed || date === this.tva.companyToday() ? null : await this.dayBefore(tx, edit.id, day);
        const after = kept
          // Exactly the day it was, with the leave, salary cut and final mark it had: working it out again can give
          // another answer, because a day from before the rules was never decided by them.
          ? await tx.dailyAttendance.update({ where, data: { ...kept, revision: revision.after.revision } })
          : revision.after;
        await this.audit(tx, actorId, date, day, removed ? null : after, { undone: edit.id, reason: edit.reason, source: REGISTER_EDIT }, after.id);
        if (removed) await tx.dailyAttendance.delete({ where });
      }
      // Leave follows the days as they are now.
      const years = new Map(dates.map((d) => [this.yearOf(d), d]));
      for (const year of years.keys()) await this.evaluator.syncLeave(tx, userId, year);
    }, TRANSACTION);
    return { undone: dates.length };
  }

  /**
   * The stored day as it was before an edit, from the edit's own history entry.
   * Null when the day was worked out again since the edit (a punch, a leave
   * decision, a recalculation): what was stored is then out of date.
   */
  private async dayBefore(tx: any, editId: string, now: any): Promise<Record<string, any> | null> {
    const event = await tx.operationalEvent.findFirst({
      where: { entityType: 'DailyAttendance', entityId: now.id, action: OperationalAction.ATTENDANCE_OFFICIAL_REVISED, metadata: { path: ['regularizationId'], equals: editId } },
      select: { beforeValue: true, afterValue: true },
    });
    const stored = event?.beforeValue?.day;
    if (!stored || event.afterValue?.sourceFingerprint !== now.sourceFingerprint) return null;
    const { id: _id, userId: _userId, date: _date, createdAt: _createdAt, updatedAt: _updatedAt, revision: _revision, ...rest } = stored;
    return { ...rest, cutDetail: rest.cutDetail ?? Prisma.DbNull };
  }

  // ── checks ─────────────────────────────────────────────────────────────────

  private idOf(actor: any): string {
    return actor?.id ?? actor?.sub;
  }

  /** The person, when the viewer may see them. */
  private async person(actor: any, userId: string) {
    const scope = await this.access.assertTab(actor, 'attendance');
    const person = await this.prisma.user.findFirst({ where: { AND: [{ id: userId }, this.scopes.userWhere(scope)] }, select: { id: true, name: true } });
    if (!person) throw new NotFoundException('That person is not in your view.');
    return { scope, person };
  }

  private async mayEdit(actor: any, userId: string): Promise<string> {
    const { scope } = await this.person(actor, userId);
    if (scope.kind !== 'COMPANY') throw new ForbiddenException('Only HR or an administrator can change attendance.');
    const actorId = this.idOf(actor);
    if (actorId === userId) throw new ForbiddenException('You cannot change your own attendance. Ask another HR person or an Admin.');
    return actorId;
  }

  private dates(input: unknown): string[] {
    if (!Array.isArray(input) || !input.length) throw new BadRequestException('Pick at least one day.');
    const dates = [...new Set(input)].sort() as string[];
    if (dates.length > MAX_DAYS) throw new BadRequestException(`At most ${MAX_DAYS} days at once.`);
    const today = this.tva.companyToday();
    for (const d of dates) {
      if (typeof d !== 'string' || !DATE_RE.test(d) || Number.isNaN(asDate(d).getTime()) || iso(asDate(d)) !== d) throw new BadRequestException('Dates must be yyyy-MM-dd.');
      if (d > today) throw new BadRequestException(`${longDate(d)} has not happened yet.`);
    }
    return dates;
  }

  private yearOf(date: string) {
    return this.tva.financialYear(asDate(date)).startYear;
  }

  /** Leave follows the days once per year, on the last day of it that changes. */
  private lastOfYear(dates: string[], i: number) {
    return i === dates.length - 1 || this.yearOf(dates[i]) !== this.yearOf(dates[i + 1]);
  }

  private clock(at: Date) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: this.tva.companyTimezone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  }

  private audit(tx: any, actorId: string, businessDate: string, before: any, after: any, metadata: Record<string, any>, entityId = after?.id) {
    const snap = (d: any) => (d ? { status: d.status, punchInAt: d.punchInAt, punchOutAt: d.punchOutAt, workedMinutes: d.workedMinutes, lateMinutes: d.lateMinutes, leaveDeducted: d.leaveDeducted, lwpDeducted: d.lwpDeducted, evaluationState: d.evaluationState, revision: d.revision, sourceFingerprint: d.sourceFingerprint } : undefined);
    return tx.operationalEvent.create({
      data: {
        actorId, entityType: 'DailyAttendance', entityId, action: OperationalAction.ATTENDANCE_OFFICIAL_REVISED,
        fromState: before?.status ?? 'NONE', toState: after?.status ?? 'NONE', metadata: { businessDate, ...metadata }, // The whole day before an edit: undo puts exactly this back.
        beforeValue: before && metadata.regularizationId ? { ...snap(before), day: JSON.parse(JSON.stringify(before)) } : snap(before), afterValue: snap(after),
      },
    });
  }
}

/** basedOnFingerprint of an edit made on a day that had no record. */
const NO_DAY = 'NONE';
