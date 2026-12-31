import { ConflictException, Injectable, Logger, Optional } from '@nestjs/common';
import { dayPunches, sessionEvidenceOn, sessionTimes } from './day-punches';
import { createHash } from 'crypto';
import type { DailyAttendanceStatus } from '@prisma/client';
import { monthReads, readingThrough } from './month-reads';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import {
  assessSettlement,
  businessMonthOf,
  SettledAttendanceError,
  type CorrectionAuthority,
  type SettlementReason,
} from './attendance-settlement';
import { lockAttendanceMonth } from './attendance-month-lock';
import { DailyContextService } from '../context/daily-context.service';
import { LeaveFactsService } from './leave-facts.service';
import type { DailyAttendanceContext } from '../context/daily-context.types';
import {
  EVALUATOR_VERSION,
  NON_REVIEW_FLAGS,
  type AttendanceCalculationReason,
  type AttendanceExceptionFlag,
  type DailyAttendanceResult,
  type EvaluationProvenance,
  type EvaluationState,
  type LeaveDayFacts,
} from './daily-attendance.types';
import {
  classifyRefinedAttendance,
  DEFAULT_HALF_DAY_ARRIVAL_MINUTES,
  HALF_DAY_MAXIMUM_MINUTES,
  HALF_DAY_REQUIRED_MINUTES,
} from './refined-attendance-policy';
import { AttendanceRulesService } from '../rules/attendance-rules.service';
import { LeaveLedgerService } from '../rules/leave-ledger.service';
import { REGISTER_EDIT, REGISTER_EDIT_TIMES } from '../regularization/correction-proposal';
import { applyDayRules, ATTENDED, type GoverningDecision } from '../rules/day-rules';
import { ATTENDANCE_V2_SETTING_KEY } from '../punch/punch-evidence.types';

/**
 * An approved correction was applied to a day the evaluator cannot make
 * official: setup incomplete (CONTEXT_BLOCKED), attendance exempt, or not
 * employed. Such a day has no official status (an older row written before the
 * setup broke may still exist), so there is nothing the correction can settle.
 * A 409, so callers inside a transaction roll back and the reviewer is told why
 * instead of receiving a 500.
 */
export class AttendanceNotOfficialError extends ConflictException {
  constructor(businessDate: string, calculationReason: string) {
    super({
      code: 'ATTENDANCE_NOT_OFFICIAL',
      message:
        calculationReason === 'CONTEXT_BLOCKED'
          ? `Attendance setup for this employee on ${businessDate} is incomplete, so the correction cannot be applied yet. Fix the employee's attendance setup, then decide again.`
          : `Attendance does not apply to this employee on ${businessDate}, so there is no attendance day to correct.`,
      businessDate,
      calculationReason,
    });
  }
}

/** What the evaluation read about the day, for the rules to price it. */
interface DayFactsSeen {
  /** A rule version governs the date. */
  ruled: boolean;
  leave: LeaveDayFacts | null;
  decision: GoverningDecision | null;
}

/**
 * The Daily Attendance Evaluator (AE-1).
 *
 * Turns resolved context + approved leave + immutable punch evidence + the
 * workday's own totals into the single official answer for one employee on one
 * business date.
 *
 * Three rules govern everything below:
 *
 *  1. It never recalculates workday internals. `totalWorkMinutes` and
 *     `totalBreakMinutes` are read from the finalized WorkSession, because the
 *     workday engine already owns that arithmetic (meeting-as-work included)
 *     and a second implementation would eventually disagree with the first.
 *
 *  2. It never manufactures a payroll-affecting outcome. Where management has
 *     not decided, the day becomes NEEDS_REVIEW — not ABSENT, not LWP, not a
 *     half day, and never a leave deduction.
 *
 *  3. It never mutates evidence. Punch rows and work sessions are read-only
 *     here; the only thing written is the DailyAttendance result itself.
 */
/** Questions about hours and lateness, which a day off that was worked does not ask. */
const OFF_DAY_IGNORED_FLAGS: ReadonlySet<AttendanceExceptionFlag> = new Set<AttendanceExceptionFlag>([
  'LATE_BEYOND_PUNCH_WINDOW',
  'INSUFFICIENT_PRESENCE_SPAN',
  'BREAK_EXCEEDS_ALLOWANCE',
  'INSUFFICIENT_EFFECTIVE_WORK',
]);

@Injectable()
export class DailyAttendanceEvaluatorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly dailyContext: DailyContextService,
    private readonly leaveFacts: LeaveFactsService,
    @Optional() private readonly rules?: AttendanceRulesService,
    @Optional() private readonly ledger?: LeaveLedgerService,
  ) {}

  private readonly logger = new Logger(DailyAttendanceEvaluatorService.name);

  /**
   * Evaluates one employee-date WITHOUT writing anything.
   *
   * Separated from persistence so the same logic can answer "what would today
   * look like right now?" for a live UI, where writing a provisional row on
   * every page load would be wrong.
   */
  async evaluate(
    userId: string,
    businessDate: string,
    client: any = this.prisma,
  ): Promise<DailyAttendanceResult> {
    const governing = (await this.rules?.rulesOn(businessDate)) ?? null;
    const facts: DayFactsSeen = { ruled: governing !== null, leave: null, decision: null };
    const result = await this.evaluateFacts(userId, businessDate, client, facts);
    if (!governing || !result.official) return result;

    // The rules price the day; they do not decide what happened on it. What
    // happened (punches, leave, corrections) was settled above.
    const ruled = applyDayRules(result, {
      rules: governing.rules,
      ruleVersionId: governing.id,
      leave: facts.leave,
      decision: facts.decision,
      arrivalSeconds: result.punchInAt ? this.companySeconds(result.punchInAt) : null,
    });
    ruled.sourceFingerprint = this.fingerprint(ruled);
    return ruled;
  }

  /**
   * This evaluator for one person over a range of days, reading each table once
   * instead of once per day. Same rules, same answers. For reading only, and
   * for one request: it does not see changes made after it is created.
   */
  forDateRange(userId: string, from: string, to: string): Pick<DailyAttendanceEvaluatorService, 'evaluate'> {
    const prisma = monthReads(this.prisma, userId, from, to);
    return readingThrough(this as DailyAttendanceEvaluatorService, {
      prisma,
      dailyContext: this.dailyContext.readingFrom(prisma),
      leaveFacts: readingThrough(this.leaveFacts, { prisma }),
    });
  }

  /** Seconds after midnight, company time. */
  private companySeconds(value: Date): number {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: this.tva.companyTimezone(), hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(value);
    const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return part('hour') * 3600 + part('minute') * 60 + part('second');
  }

  private async evaluateFacts(
    userId: string,
    businessDate: string,
    client: any,
    facts: DayFactsSeen,
  ): Promise<DailyAttendanceResult> {
    const at = new Date(`${businessDate}T00:00:00.000Z`);
    const context = await this.dailyContext.resolveDailyContext(userId, at);

    // ── Applicability gate ───────────────────────────────────────────────
    // A configuration gap must never become an attendance outcome. None of
    // these produce an official classification, and none are persisted.
    if (context.attendanceApplicability !== 'REQUIRED') {
      const reason: AttendanceCalculationReason =
        context.attendanceApplicability === 'EXEMPT'
          ? 'NOT_APPLICABLE_EXEMPT'
          : context.attendanceApplicability === 'NOT_EMPLOYED'
            ? 'NOT_APPLICABLE_NOT_EMPLOYED'
            : 'CONTEXT_BLOCKED';

      return this.unofficial(userId, businessDate, context, reason);
    }

    const flags: AttendanceExceptionFlag[] = [];
    const leave = await this.leaveFacts.resolveForDate(userId, businessDate);

    if (leave.kind === 'AMBIGUOUS') {
      // Two approved leaves covering one date is a data problem. The day is
      // still evaluated on its punch evidence so a full workday is not lost,
      // but a human has to settle which leave applies.
      flags.push('AMBIGUOUS_APPROVED_LEAVE');
    }

    // ── Non-working days ─────────────────────────────────────────────────
    const calendar = context.calendar;
    if (!calendar.expectedCompanyWorkingDay) {
      const worked = await this.workedOffDay(userId, businessDate, context, client, facts.ruled);
      if (worked) return worked;
      return this.nonWorkingDay(userId, businessDate, context, leave, flags);
    }

    facts.leave = leave;

    // Under the rules an HR correction, or HR's own sheet, decides the day
    // before approved leave does. (Without rules, leave is read first.)
    if (facts.ruled && leave.hasApprovedLeave && (await this.hasDecidedStatus(client, userId, businessDate))) {
      return this.workingDay(userId, businessDate, context, { hasApprovedLeave: false, kind: 'NONE', leaveRequestId: leave.leaveRequestId }, flags, client, facts);
    }

    // ── Working day with proven leave ────────────────────────────────────
    if (
      leave.hasApprovedLeave &&
      leave.kind !== 'AMBIGUOUS' &&
      leave.kind !== 'HALF_DAY_PAID' &&
      leave.kind !== 'HALF_DAY_UNPAID'
    ) {
      return this.leaveDay(userId, businessDate, context, leave, flags);
    }

    // ── Working day: punch and workday facts ─────────────────────────────
    return this.workingDay(userId, businessDate, context, leave, flags, client, facts);
  }

  /** Whether an applied correction (HR's or an imported sheet's) states this day's status. */
  private async hasDecidedStatus(client: any, userId: string, businessDate: string): Promise<boolean> {
    const row = await client.attendanceRegularization.findFirst({
      where: {
        userId,
        date: this.tva.companyDateOnly(new Date(`${businessDate}T00:00:00.000Z`)),
        proposedStatus: { not: null },
        OR: [
          { status: 'HR_APPROVED', hrDecisionAt: { not: null } },
          { status: 'APPROVED', applicationStatus: 'APPLIED', decidedAt: { not: null } },
        ],
      },
      select: { id: true },
    });
    return row !== null;
  }

  /**
   * Evaluates and persists the official result.
   *
   * Idempotent by design: an unchanged re-evaluation neither duplicates nor
   * rewrites the row, and a finalized or locked day is never recalculated.
   */
  async evaluateAndPersist(userId: string, businessDate: string) {
    const result = await this.evaluate(userId, businessDate);

    // Non-applicable and blocked days produce no official record at all.
    if (!result.official || result.status === null) {
      return { result, persisted: false, reason: 'NOT_OFFICIAL' as const };
    }

    const date = this.tva.companyDateOnly(new Date(`${businessDate}T00:00:00.000Z`));
    const existing = await this.prisma.dailyAttendance.findUnique({
      where: { userId_date: { userId, date } },
    });

    if (existing) {
      // A finalized or locked day is settled. Later corrections belong to the
      // regularization workflow, which is audited; silently recomputing over a
      // locked result would erase a decision somebody already made.
      if (existing.locked || existing.evaluationState === 'FINALIZED') {
        return { result, persisted: false, reason: 'LOCKED' as const, record: existing };
      }
      // Same inputs, same answer: nothing to write.
      if (existing.sourceFingerprint === result.sourceFingerprint) {
        // A day without a punch costs leave only once it is over (see LeaveLedgerService), so it is counted now.
        if (existing.status === 'ABSENT' && businessDate < this.tva.companyToday()) await this.syncLedger(userId, businessDate);
        return { result, persisted: false, reason: 'UNCHANGED' as const, record: existing };
      }
    }

    const data = this.toRow(result);
    const record = await this.prisma.dailyAttendance.upsert({
      where: { userId_date: { userId, date } },
      create: { userId, date, ...data },
      update: data,
    });

    await this.syncLedger(userId, businessDate);

    return { result, persisted: true, reason: 'WRITTEN' as const, record };
  }

  /**
   * The day is saved either way; a ledger that could not follow it is
   * brought in line by the next change to any of the person's days.
   */
  private async syncLedger(userId: string, businessDate: string): Promise<void> {
    if (!this.ledger) return;
    await this.ledger.sync(userId, this.ledger.yearOf(businessDate)).catch((error: any) => {
      this.logger.error(`Leave ledger did not follow ${userId} ${businessDate}: ${error?.message ?? error}`);
    });
  }

  /**
   * Rewrites the official record after an approved correction.
   *
   * This is the ONLY path allowed to write over a FINALIZED day, and it exists
   * precisely so that "finalized" can mean something: the ordinary evaluator
   * refuses, and only an approved, audited correction may revise the fact.
   *
   * Runs inside the approver's transaction so the correction and the revised
   * official result commit together.
   */
  async reviseForApprovedCorrection(
    tx: any,
    userId: string,
    businessDate: string,
    regularizationId: string | null,
    // skipLedger: an import changes hundreds of days and syncs each person once at the end.
    options: { authority?: CorrectionAuthority; skipLedger?: boolean } = {},
  ): Promise<{ before: any; after: any; result: DailyAttendanceResult }> {
    const date = this.tva.companyDateOnly(new Date(`${businessDate}T00:00:00.000Z`));
    const before = await tx.dailyAttendance.findUnique({
      where: { userId_date: { userId, date } },
    });

    // THE SETTLEMENT GATE, AT THE CHOKEPOINT.
    //
    // Deliberately here rather than in the caller. This is the only method that
    // writes an official attendance revision, so a bulk importer cannot reach
    // the record by forgetting a check, taking a different code path, or being
    // written later by someone who did not read this file.
    //
    // It runs INSIDE the caller's transaction, after the row locks are held, so
    // it is also the apply-time re-check: a month finalized between a preview
    // and the click that applies it is caught here, not in a stale preview.
    //
    // The default authority is INDIVIDUAL_REVIEW, which is refused only by a
    // month already SENT to Finance. A bulk caller is refused by any settled
    // state at all.
    //
    // BOTH authorities read the month, because both can now be refused by it.
    // The lock comes first: reading the month without holding it would only
    // narrow the race, not close it -- finalize() could commit between this
    // read and the write below, and the correction would land in a month that
    // was open when it looked and closed when it wrote.
    const authority: CorrectionAuthority = options.authority ?? 'INDIVIDUAL_REVIEW';
    const month = businessMonthOf(businessDate);

    await lockAttendanceMonth(tx, month);

    const monthClose = await tx.attendanceMonthClose.findUnique({
      where: { month },
      select: { status: true },
    });
    const settlement = assessSettlement({ day: before, monthClose }, authority);
    if (settlement.blocked.length > 0) {
      throw new SettledAttendanceError(businessDate, settlement.blocked);
    }

    // Re-evaluated through the SAME evaluator, now seeing the approved
    // correction. The corrected day stays explainable by the ordinary rules
    // rather than being hand-patched into shape.
    const result = await this.evaluate(userId, businessDate, tx);

    // Same rule as evaluateAndPersist(): a day with no official result gets no
    // official record. Writing it would put status null into a NOT NULL column,
    // which Prisma rejects as a validation error (a 500 for the reviewer).
    if (!result.official || result.status === null) {
      throw new AttendanceNotOfficialError(businessDate, result.calculationReason);
    }

    const data = this.toRow(result);

    const after = await tx.dailyAttendance.upsert({
      where: { userId_date: { userId, date } },
      create: {
        userId,
        date,
        ...data,
        revision: (before?.revision ?? 0) + 1,
        lastRegularizationId: regularizationId,
      },
      update: {
        ...data,
        revision: (before?.revision ?? 0) + 1,
        lastRegularizationId: regularizationId,
      },
    });

    if (!options.skipLedger) await this.ledger?.sync(userId, this.ledger.yearOf(businessDate), tx);

    return { before, after, result };
  }

  /** The person's leave follows their days, inside the caller's transaction. */
  async syncLeave(tx: any, userId: string, year: number): Promise<void> {
    await this.ledger?.sync(userId, year, tx);
  }

  /**
   * Works out one stored day again under the rules in force on it, for an
   * Admin's recalculation. Unlike evaluateAndPersist() it also rewrites a day
   * finalized by the nightly job (which stays finalized), and never one in a
   * month closed for payroll or sent to Finance. The caller syncs the ledger.
   */
  async reviseForRules(tx: any, userId: string, businessDate: string, result: DailyAttendanceResult): Promise<boolean> {
    if (!result.official || result.status === null) return false;
    await lockAttendanceMonth(tx, businessMonthOf(businessDate));
    const date = this.tva.companyDateOnly(new Date(`${businessDate}T00:00:00.000Z`));
    const [before, monthClose] = await Promise.all([
      tx.dailyAttendance.findUnique({ where: { userId_date: { userId, date } } }),
      tx.attendanceMonthClose.findUnique({ where: { month: businessMonthOf(businessDate) }, select: { status: true } }),
    ]);
    if (!before || before.sourceFingerprint === result.sourceFingerprint) return false;
    if (assessSettlement({ day: before, monthClose }, 'APPROVED_SHEET_IMPORT').blocked.length > 0) return false;
    const staysFinal = before.evaluationState === 'FINALIZED' && result.evaluationState === 'CALCULATED';
    await tx.dailyAttendance.update({
      where: { id: before.id },
      data: { ...this.toRow(result), ...(staysFinal ? { evaluationState: 'FINALIZED' } : {}), revision: (before.revision ?? 0) + 1 },
    });
    return true;
  }

  /**
   * Marks a day's official result final.
   *
   * Deliberately a separate, explicit action: nothing in the read path or the
   * ordinary evaluation path may finalize, because finalization is what removes
   * the day from routine recalculation.
   */
  async finalize(userId: string, businessDate: string) {
    const date = this.tva.companyDateOnly(new Date(`${businessDate}T00:00:00.000Z`));
    const existing = await this.prisma.dailyAttendance.findUnique({
      where: { userId_date: { userId, date } },
    });
    if (!existing) return { finalized: false, reason: 'NO_RECORD' as const };
    if (existing.evaluationState === 'NEEDS_REVIEW') {
      // A day with open questions is not payroll-final by definition.
      return { finalized: false, reason: 'NEEDS_REVIEW' as const, record: existing };
    }
    if (existing.evaluationState === 'FINALIZED') {
      return { finalized: false, reason: 'ALREADY_FINAL' as const, record: existing };
    }

    const record = await this.prisma.dailyAttendance.update({
      where: { userId_date: { userId, date } },
      data: { evaluationState: 'FINALIZED', locked: true, lockedAt: this.tva.now() },
    });
    return { finalized: true, reason: 'FINALIZED' as const, record };
  }

  // ───────────────────────────────────────────────────────────────────────
  // Branches
  // ───────────────────────────────────────────────────────────────────────

  /**
   * Work on a weekly off or a holiday: the day is Present with its own punch
   * times, and costs nothing whatever its hours. It counts once both punches are
   * there, or when HR (or HR's sheet) says the person was present. Null when
   * nothing was worked, so the day stays an ordinary day off.
   */
  private async workedOffDay(
    userId: string,
    businessDate: string,
    context: DailyAttendanceContext,
    client: any,
    ruled: boolean,
  ): Promise<DailyAttendanceResult | null> {
    const seen: DayFactsSeen = { ruled, leave: null, decision: null };
    const day = await this.workingDay(userId, businessDate, context, { hasApprovedLeave: false, kind: 'NONE', leaveRequestId: null }, [], client, seen);
    const stated = seen.decision?.status ?? null;
    if (stated !== null && stated !== 'HALF_DAY' && !ATTENDED.has(stated)) return null;
    if (stated === null && (!day.punchInAt || !day.punchOutAt)) return null;

    const weeklyOff = !context.calendar.override && !context.calendar.holiday.isHoliday && context.calendar.weeklyOff.isWeeklyOff;
    return this.build({
      userId,
      businessDate,
      context,
      status: 'PRESENT',
      reason: weeklyOff ? 'WORKED_ON_WEEKLY_OFF' : 'WORKED_ON_HOLIDAY',
      flags: day.exceptionFlags.filter((flag) => !OFF_DAY_IGNORED_FLAGS.has(flag)),
      punchInAt: day.punchInAt,
      punchOutAt: day.punchOutAt,
      workedMinutes: day.workedMinutes,
      breakMinutes: day.breakMinutes,
      presenceMinutes: day.presenceMinutes,
      punchInEvidenceId: day.provenance.punchInEvidenceId,
      punchOutEvidenceId: day.provenance.punchOutEvidenceId,
      workSessionIds: day.provenance.workSessionIds,
      leaveDeducted: 0,
      lwpDeducted: 0,
    });
  }

  private nonWorkingDay(
    userId: string,
    businessDate: string,
    context: DailyAttendanceContext,
    leave: LeaveDayFacts,
    flags: AttendanceExceptionFlag[],
  ): DailyAttendanceResult {
    const cal = context.calendar;

    let status: DailyAttendanceStatus = 'HOLIDAY';
    let reason: AttendanceCalculationReason = 'HOLIDAY';

    if (cal.override?.type === 'COMPANY_CLOSURE') {
      status = 'HOLIDAY';
      reason = 'COMPANY_CLOSURE';
    } else if (cal.holiday.isHoliday) {
      status = 'HOLIDAY';
      reason = 'HOLIDAY';
    } else if (cal.weeklyOff.isWeeklyOff) {
      status = 'WEEKLY_OFF';
      reason = 'WEEKLY_OFF';
    }

    // Approved leave landing on a non-working day deducts NOTHING here. The
    // leave policy's own holidaysExcluded/weeklyOffExcluded settings are what
    // would authorise a deduction, and inventing one would quietly cost the
    // employee a day off. Flagged so it is visible rather than lost.
    if (leave.hasApprovedLeave) flags.push('LEAVE_ON_NON_WORKING_DAY');

    return this.build({
      userId,
      businessDate,
      context,
      status,
      reason,
      flags,
      leaveRequestId: leave.leaveRequestId,
      // Deliberately zero. See above.
      leaveDeducted: 0,
      lwpDeducted: 0,
    });
  }

  private leaveDay(
    userId: string,
    businessDate: string,
    context: DailyAttendanceContext,
    leave: LeaveDayFacts,
    flags: AttendanceExceptionFlag[],
  ): DailyAttendanceResult {
    let status: DailyAttendanceStatus;
    let reason: AttendanceCalculationReason;
    let leaveDeducted = 0;
    let lwpDeducted = 0;

    switch (leave.kind) {
      case 'PAID':
        status = 'LEAVE';
        reason = 'APPROVED_PAID_LEAVE';
        leaveDeducted = 1;
        break;
      case 'UNPAID':
        // LWP because the leave record itself says UNPAID, not because a
        // balance lookup came back empty.
        status = 'LWP';
        reason = 'APPROVED_UNPAID_LEAVE';
        lwpDeducted = 1;
        break;
      case 'HALF_DAY_PAID':
        // An explicitly approved half day is proven, not manufactured, so
        // automaticHalfDayEnabled does not gate it.
        status = 'HALF_DAY';
        reason = 'APPROVED_HALF_DAY_LEAVE';
        leaveDeducted = 0.5;
        break;
      case 'HALF_DAY_UNPAID':
        status = 'HALF_DAY';
        reason = 'APPROVED_HALF_DAY_LEAVE';
        lwpDeducted = 0.5;
        break;
      case 'PARTIALLY_FUNDED':
        // The company funded part of this leave and not the rest, but the
        // request records only totals -- not which dates were unpaid. Marking
        // this date LEAVE or LWP would be a guess with a pay consequence, so
        // the day is recorded as leave and sent for review instead.
        status = 'LEAVE';
        reason = 'APPROVED_PARTIALLY_FUNDED_LEAVE';
        flags.push('PARTIALLY_FUNDED_LEAVE');
        break;
      case 'SETTLEMENT_PENDING':
        // Approved while leave setup was pending: protected as leave, nothing
        // deducted, and kept in review (out of payroll) until it is settled.
        status = 'LEAVE';
        reason = 'APPROVED_LEAVE_SETTLEMENT_PENDING';
        flags.push('LEAVE_SETTLEMENT_PENDING');
        break;
      case 'PROVISIONAL_EMERGENCY':
        // Phase 3: same-day Emergency Leave protects the day at once, but it
        // is not approved yet, so nothing is deducted and the day stays in
        // review until the TL/Manager decides. Never absent.
        status = 'LEAVE';
        reason = 'PROVISIONAL_EMERGENCY_LEAVE';
        flags.push('EMERGENCY_LEAVE_PROVISIONAL');
        break;
      default:
        status = 'LEAVE';
        reason = 'APPROVED_PAID_LEAVE';
        leaveDeducted = 1;
    }

    return this.build({
      userId,
      businessDate,
      context,
      status,
      reason,
      flags,
      leaveRequestId: leave.leaveRequestId,
      leaveDeducted,
      lwpDeducted,
    });
  }

  private async workingDay(
    userId: string,
    businessDate: string,
    context: DailyAttendanceContext,
    leave: LeaveDayFacts,
    flags: AttendanceExceptionFlag[],
    client: any,
    facts: DayFactsSeen,
  ): Promise<DailyAttendanceResult> {
    const date = this.tva.companyDateOnly(new Date(`${businessDate}T00:00:00.000Z`));

    const [evidence, sessions, approvals] = await Promise.all([
      client.attendancePunchEvidence.findMany({
        where: { userId, businessDate: date },
        orderBy: { serverOccurredAt: 'asc' },
      }),
      client.workSession.findMany({
        where: { userId, date },
        orderBy: { createdAt: 'asc' },
      }),
      // AR-1: the approved corrections for this day. Corrections change the
      // official INTERPRETATION of the day; the punch rows and work sessions
      // above are read exactly as recorded and never rewritten.
      //
      // WHY THIS IS A findMany AND NOT A findFirst.
      //
      // The question is "which HR DECISION governs this day", and the answer is
      // ordered by when the decision was taken. hrDecisionAt is nullable, and
      // `ORDER BY hrDecisionAt DESC` puts NULLs FIRST in PostgreSQL -- verified
      // against 18.6, not assumed -- so an HR_APPROVED row carrying no decision
      // timestamp would outrank every decision taken afterwards, permanently,
      // and freeze the day at its values.
      //
      // Null PLACEMENT is the wrong thing to argue about, though. A row with no
      // decision timestamp is not a dated decision, so it cannot take part in an
      // ordering by decision time at all -- ranking it last still lets it govern
      // whenever it is the only row. It is excluded from authority below.
      //
      // But excluding it silently would be its own bug: an approval that the
      // attendance record then ignores, with nobody told. So both facts are
      // taken from ONE query and the rule is finished in TypeScript, where it is
      // visible and testable: the governing decision is the newest DATED one,
      // and any undated approval raises an exception flag instead of vanishing.
      //
      // createdAt then id break the remaining tie. Two corrections decided in
      // the same millisecond otherwise resolve in whatever order the plan
      // returns, which is not a rule.
      // Phase 3: a single-decision APPROVED correction governs only once it has
      // actually been APPLIED; one held at REVIEW_REQUIRED (locked or closed
      // day) must not rewrite the day by being re-evaluated.
      client.attendanceRegularization.findMany({
        where: {
          userId,
          date,
          OR: [{ status: 'HR_APPROVED' }, { status: 'APPROVED', applicationStatus: 'APPLIED' }],
        },
        orderBy: [
          { hrDecisionAt: { sort: 'desc', nulls: 'last' } },
          { decidedAt: { sort: 'desc', nulls: 'last' } },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        // One employee-day cannot legitimately accumulate many approved
        // corrections: only one may be open at a time, so they are strictly
        // serialized. Bounded so a pathological day cannot load without limit.
        take: 10,
        // Avoid selecting the additive policyCorrectionType column here. This
        // evaluation only needs the governing decision and punch correction,
        // and older local preview schemas can safely answer that contract.
        select: {
          id: true,
          status: true,
          applicationStatus: true,
          hrDecisionAt: true,
          decidedAt: true,
          createdAt: true,
          requestedPunchIn: true,
          requestedPunchOut: true,
          proposedStatus: true,
          entrySource: true,
          actorRoleAtEntry: true,
          requestType: true,
          ...(facts.ruled ? { proposedLeaveType: true, proposedHalfDay: true } : {}),
        },
      }),
    ]);

    // The newest DATED decision governs. An undated one never does.
    // Decision time: the legacy HR decision, or the Phase 3 single decision.
    // A legacy HR_APPROVED row is dated by hrDecisionAt; a Phase 3 APPROVED row
    // by decidedAt. The newest dated decision of either kind governs.
    const decidedAtOf = (c: any): Date | null | undefined => (c.status === 'APPROVED' ? c.decidedAt : c.hrDecisionAt);
    const isDated = (c: any) => decidedAtOf(c) !== null;
    const dated = approvals
      .map((c: any, i: number) => ({ c, i }))
      .filter(({ c }: any) => isDated(c))
      .sort((x: any, y: any) => {
        const tx = decidedAtOf(x.c);
        const ty = decidedAtOf(y.c);
        if (tx instanceof Date && ty instanceof Date && tx.getTime() !== ty.getTime()) return ty.getTime() - tx.getTime();
        return x.i - y.i;
      })
      .map(({ c }: any) => c);
    const correction = dated[0] ?? null;

    // An approved correction with no decision timestamp cannot be placed in
    // time, so it is not allowed to rewrite attendance -- but somebody approved
    // it, and a decision that quietly stops applying is worse than a loud one.
    // The day goes to review rather than silently ignoring the row.
    if (approvals.some((c: any) => !isDated(c))) {
      flags.push('APPROVED_CORRECTION_WITHOUT_DECISION_TIME');
    }

    const { punchIn, punchOut } = dayPunches(evidence as any[]);
    const workSessionIds = sessions.map((s) => s.id);

    // Start Work / End Work sessions are attendance evidence only for days
    // before photo + location punches became compulsory. On and after that
    // date they are not; with no date configured a session-only day is left
    // for review rather than guessed either way.
    const sessionEvidence = evidence.length > 0 ? 'NOT_NEEDED' : await this.sessionEvidenceRule(businessDate, client);
    const sessionsCount = sessionEvidence === 'COUNTS' || sessionEvidence === 'REVIEW';
    const { in: sessionIn, out: sessionOut } = sessionTimes(sessionsCount ? sessions : []);

    // An approved correction supplies the official punch times the raw evidence
    // could not. Applied HERE, before the branches, so a supplied punch-out
    // simply is not missing any more -- rather than being flagged missing and
    // then contradicted further down.
    const correctedIn = correction?.requestedPunchIn ?? null;
    const correctedOut = correction?.requestedPunchOut ?? null;
    const isCorrected = !!correction && (!!correctedIn || !!correctedOut || !!correction.proposedStatus);
    if (isCorrected) flags.push('CORRECTED_BY_REGULARIZATION');
    // HR set the day in a register: what they chose is the day, whatever was punched.
    const registerStatus: string | null = isCorrected && correction.actorRoleAtEntry === REGISTER_EDIT ? correction.proposedStatus ?? null : null;
    const excused = registerStatus === 'LATE_EXEMPTED';
    if (excused) flags.push('EXCUSED_BY_HR');
    if (isCorrected) {
      facts.decision = {
        status: correction.proposedStatus ?? null,
        fromSheet: correction.entrySource === 'BULK_IMPORT' || correction.entrySource === 'HISTORICAL_IMPORT',
        leaveType: correction.proposedLeaveType ?? null,
        halfDaySession: correction.proposedHalfDay ?? null,
        // Both times and "present": the rules price the times HR gave.
        fromRegister: registerStatus !== null,
        byTimes: registerStatus === 'PRESENT' && correction.requestType === REGISTER_EDIT_TIMES && !!correctedIn && !!correctedOut,
      };
    }

    // HR's sheet says the person was away and states no times: punches Apex holds
    // for the day stay stored as evidence, but are not the day's official times.
    // The same holds when HR sets the day to anything but present or a half day.
    const awayOnSheet = (!!facts.decision?.fromSheet && !correctedIn && !correctedOut
      && ['ABSENT', 'LEAVE', 'LWP'].includes(facts.decision.status ?? ''))
      || (registerStatus !== null && registerStatus !== 'HALF_DAY' && !ATTENDED.has(registerStatus));

    // Resolved here, above the early returns, purely so every working-day
    // result can REPORT the bar it was judged against — including the open-day
    // and incomplete-pair branches below, which return before the duration
    // rules run. The value is identical to the one those rules use: the alias
    // further down is the same constant, so there is still exactly one
    // resolution of this number and no second fallback.
    //
    // Nothing is compared against it here, so no branch changes.
    const requiredPresenceMinutes =
      context.shift?.minimumWorkingMinutes ?? context.attendancePolicy?.minimumWorkingMinutes ?? 540;

    this.collectEvidenceExceptions(evidence, flags);

    // An approved half day is an explicit expectation, not an hours-based
    // guess. Validate its own session-specific punches before the ordinary
    // full-day lateness and duration rules can classify the day.
    if (leave.kind === 'HALF_DAY_PAID' || leave.kind === 'HALF_DAY_UNPAID') {
      return this.explicitHalfDay({
        userId,
        businessDate,
        context,
        leave,
        flags,
        punchInAt: correctedIn ?? punchIn?.serverOccurredAt ?? sessionIn,
        punchOutAt: correctedOut ?? punchOut?.serverOccurredAt ?? sessionOut,
        punchInEvidenceId: punchIn?.id ?? null,
        punchOutEvidenceId: punchOut?.id ?? null,
        workSessionIds,
        workedMinutes: sessions
          .filter((session) => !!session.logoutAt)
          .reduce((total, session) => total + (session.totalWorkMinutes ?? 0), 0),
        breakMinutes: sessions
          .filter((session) => !!session.logoutAt)
          .reduce((total, session) => total + (session.totalBreakMinutes ?? 0), 0),
      });
    }

    // ── No evidence at all ───────────────────────────────────────────────
    // No punch, no approved leave and no correction on a day the company
    // expected work is ABSENT, one full day unpaid. Start Work sessions do not
    // count here once punches are compulsory. The employee can still raise a
    // correction, which re-evaluates the day.
    const hasSessionEvidence = sessionsCount && sessions.length > 0;
    if (evidence.length === 0 && !hasSessionEvidence && !isCorrected) {
      flags.push('NO_ATTENDANCE_EVIDENCE');
      // Phase 3: the three-day unreported-absence rule already decided this
      // day (and HR has not corrected it). Re-evaluation keeps that decision
      // instead of quietly turning it back into a missing punch.
      const decision = await client.unreportedAbsenceDecision?.findUnique?.({
        where: { userId_businessDate: { userId, businessDate: new Date(`${businessDate}T00:00:00.000Z`) } },
        select: { outcome: true },
      });
      if (decision?.outcome === 'APPLIED') {
        flags.push('UNREPORTED_ABSENCE_3_DAYS');
        return this.build({
          userId,
          businessDate,
          context,
          status: 'LWP',
          reason: 'UNREPORTED_ABSENCE_LWP',
          flags,
          presenceMinutes: null,
          requiredMinutes: requiredPresenceMinutes,
          leaveRequestId: leave.leaveRequestId,
          lwpDeducted: 1,
        });
      }
      return this.build({
        userId,
        businessDate,
        context,
        status: 'ABSENT',
        reason: 'NO_EVIDENCE_ON_WORKING_DAY',
        flags,
        // No punch pair exists, so presence cannot be measured. The requirement
        // that would have governed the day is still reportable.
        presenceMinutes: null,
        requiredMinutes: requiredPresenceMinutes,
        lwpDeducted: 1,
        workSessionIds,
        leaveRequestId: leave.leaveRequestId,
      });
    }

    const openSession = sessions.find((s) => !s.logoutAt);
    const closed = sessions.filter((s) => !!s.logoutAt);

    // Workday totals come from the workday engine, never recomputed here.
    let workedMinutes = awayOnSheet ? 0 : closed.reduce((n, s) => n + (s.totalWorkMinutes ?? 0), 0);
    const breakMinutes = awayOnSheet ? 0 : closed.reduce((n, s) => n + (s.totalBreakMinutes ?? 0), 0);

    const punchInAt = awayOnSheet ? null : correctedIn ?? punchIn?.serverOccurredAt ?? sessionIn;
    const punchOutAt = awayOnSheet ? null : correctedOut ?? punchOut?.serverOccurredAt ?? sessionOut;
    // The ONE place official worked time is derived rather than read. A
    // correction is a statement that the recorded session is wrong, so there is
    // no engine total to trust -- the corrected span minus the breaks the
    // workday DID record is the best available official answer, and the raw
    // session totals remain reachable through workSessionIds.
    if (isCorrected && punchInAt && punchOutAt) {
      const span = Math.floor((punchOutAt.getTime() - punchInAt.getTime()) / 60_000);
      workedMinutes = Math.max(0, span - breakMinutes);
    }

    const lateMinutes = excused ? 0 : this.lateMinutes(context, punchInAt);

    // ── Still working ────────────────────────────────────────────────────
    // Provisional only: useful for today's UI, explicitly not finalized.
    if (openSession && !awayOnSheet && registerStatus === null) {
      flags.push('WORKDAY_STILL_OPEN');
      return this.build({
        userId,
        businessDate,
        context,
        status: 'PRESENT',
        reason: 'WORKDAY_IN_PROGRESS',
        flags,
        punchInAt,
        punchOutAt: null,
        workedMinutes,
        breakMinutes,
        lateMinutes,
        // The day has not ended, so there is no punch-out and no presence span
        // yet. Null rather than a partial span: a running total compared
        // against the requirement would read as a shortfall all morning.
        presenceMinutes: null,
        requiredMinutes: requiredPresenceMinutes,
        punchInEvidenceId: punchIn?.id ?? null,
        punchOutEvidenceId: null,
        workSessionIds,
        leaveRequestId: leave.leaveRequestId,
      });
    }

    // ── Incomplete punch pair ────────────────────────────────────────────
    // Only one side of the pair exists: the session closed (possibly by the
    // auto-close scheduler) without a punch-out, or a punch-out has no
    // punch-in. No missing time is fabricated, and a human decides the day --
    // unless an approved correction already decided its status outright.
    const incompletePair = !punchInAt || !punchOutAt;
    if (incompletePair && !correction?.proposedStatus) {
      flags.push(punchInAt ? 'MISSING_PUNCH_OUT' : 'MISSING_PUNCH');
      return this.build({
        userId,
        businessDate,
        context,
        status: 'MISSING_PUNCH',
        reason: 'INCOMPLETE_PUNCH_PAIR',
        flags,
        forceReview: true,
        punchInAt,
        punchOutAt: null,
        workedMinutes,
        breakMinutes,
        lateMinutes,
        // No punch out was recorded and none is fabricated, so presence has no
        // right edge and cannot be measured.
        presenceMinutes: null,
        requiredMinutes: requiredPresenceMinutes,
        punchInEvidenceId: punchIn?.id ?? null,
        punchOutEvidenceId: punchOut?.id ?? null,
        workSessionIds,
        leaveRequestId: leave.leaveRequestId,
      });
    }

    // A session-only day with no cut-over date configured: the times are
    // shown, but whether they count is a question for a human.
    if (sessionEvidence === 'REVIEW' && !isCorrected) {
      flags.push('MISSING_PUNCH');
    }

    // ── Complete working day, subject to policy questions ────────────────
    let status: DailyAttendanceStatus = 'PRESENT';
    let reason: AttendanceCalculationReason = 'COMPLETE_WORKDAY';
    let forceReview = false;
    let leaveDeducted = 0;
    let lwpDeducted = 0;

    const policy = context.attendancePolicy;

    // ── Three distinct measures, three distinct policy fields ─────────────
    //
    //   presence span      how long the employee was at work, breaks included
    //   break minutes      how much of that span was break
    //   effective work     span minus non-meeting breaks (the workday's own total)
    //
    // The required 540 is a SPAN requirement: the shift window it accompanies
    // (10:00-19:00) is exactly 540 minutes, which is only reachable if breaks
    // sit inside it. Comparing effective work against 540 would fail everyone
    // who takes a normal lunch, which is what this replaces.
    // Resolved once, above the early returns. Aliased rather than recomputed so
    // this file keeps a single resolution of the requirement.
    const requiredSpan = requiredPresenceMinutes;
    // What this day is judged against: the full-day span, or the half-day
    // requirement once the policy classifies it as a half day.
    let requiredForDay = requiredSpan;
    const permittedBreak = policy?.permittedBreakMinutes ?? 60;
    const minimumEffectiveWork = policy?.minimumEffectiveWorkMinutes ?? null;

    // Attendance presence is punch out minus punch in. Nothing else.
    //
    // This previously fell back to summing Workday session spans when the punch
    // pair was incomplete, which let operational Workday time satisfy an
    // evidence-backed attendance requirement -- the one substitution the policy
    // exists to prevent. AttendanceConsoleService and the employee's own view
    // both already return null here; the evaluator was the outlier.
    //
    // Null means "cannot be measured", which is not the same as "zero" and not
    // the same as "insufficient". The day is already NEEDS_REVIEW in every
    // incomplete case -- MISSING_PUNCH_OUT returns early with forceReview, and
    // MISSING_PUNCH is not in NON_REVIEW_FLAGS -- so declining to measure loses
    // no signal. Asserting a shortfall we cannot compute would invent one.
    const presenceSpanMinutes: number | null =
      punchInAt && punchOutAt
        ? Math.max(0, Math.floor((punchOutAt.getTime() - punchInAt.getTime()) / 60_000))
        : null;

    // Refined policy is the current default. The thresholds live on the
    // effective-dated AttendancePolicy version, so later policy changes never
    // rewrite a historical result.
    if (presenceSpanMinutes !== null && punchInAt && punchOutAt) {
      const localTimeMinutes = (value: Date) => {
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: this.tva.companyTimezone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(value);
        return Number(parts.find((p) => p.type === 'hour')?.value ?? 0) * 60
          + Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
      };
      const refined = classifyRefinedAttendance({
        // The approved nine-hour rule is elapsed presence, including optional
        // breaks. `workedMinutes` is break-excluded productive time and must
        // never be compared with the 540-minute presence requirement.
        presenceMinutes: presenceSpanMinutes,
        punchInMinutes: localTimeMinutes(punchInAt),
        punchOutMinutes: localTimeMinutes(punchOutAt),
        requiredMinutes: requiredSpan,
        // Policy: 5 hours or less is a half day. The saved halfDayMaximumMinutes
        // setting (4.5 h by default) is the half day's completion figure, not
        // this boundary, so the boundary is the policy constant.
        halfDayMaximumMinutes: HALF_DAY_MAXIMUM_MINUTES,
        halfDayArrivalMinutes: (policy as any)?.halfDayArrivalMinutes ?? DEFAULT_HALF_DAY_ARRIVAL_MINUTES,
        lateArrivalBoundaryMinutes: policy?.lateArrivalBoundaryMinutes ?? 630,
        fullHalfDayCompletionMinutes: policy?.fullHalfDayCompletionMinutes ?? 1110,
        earlyCheckoutBoundaryMinutes: policy?.earlyCheckoutBoundaryMinutes ?? 960,
      });
      if (refined === 'FULL_DAY') {
        status = 'PRESENT';
        reason = 'REFINED_FULL_DAY';
      } else if (refined === 'HALF_DAY') {
        // An unplanned half day: the other half is unpaid. Leave balances are
        // never touched without the employee asking for leave.
        status = 'HALF_DAY';
        reason = 'REFINED_HALF_DAY';
        lwpDeducted = 0.5;
        // A half day is judged against the half-day requirement (4.5 h): under
        // it, the day is a half day with short working hours.
        requiredForDay = HALF_DAY_REQUIRED_MINUTES;
      } else {
        // Short presence and late arrival are independent facts. Keep the day
        // present and let the V2 contract expose the short-hours modifier;
        // lateMinutes independently adds LATE only after the 10:30 cutoff.
        // Short hours are flagged, never deducted.
        status = 'PRESENT';
        reason = 'REFINED_SHORT_DAY';
      }
    } else {

    // Late beyond the punch window.
    if (lateMinutes > 0) {
      status = policy?.lateExemptionEnabled ? 'LATE_EXEMPTED' : 'LATE';
      const decision = this.applyPolicyAction(
        policy?.afterPunchWindowAction,
        policy?.automaticHalfDayEnabled === true,
      );
      flags.push('LATE_BEYOND_PUNCH_WINDOW');
      if (decision.review) forceReview = true;
      if (decision.status) status = decision.status;
      leaveDeducted += decision.leaveDeducted;
      lwpDeducted += decision.lwpDeducted;
      if (decision.status || decision.review) reason = 'POLICY_DECISION_DEFERRED';
    }

    // Each duration question is asked separately, and each routes through the
    // one configured action for duration shortfalls.
    const durationShortfalls: AttendanceExceptionFlag[] = [];
    if (presenceSpanMinutes !== null && presenceSpanMinutes < requiredSpan) {
      durationShortfalls.push('INSUFFICIENT_PRESENCE_SPAN');
    }
    if (breakMinutes > permittedBreak) durationShortfalls.push('BREAK_EXCEEDS_ALLOWANCE');
    if (minimumEffectiveWork !== null && workedMinutes < minimumEffectiveWork) {
      durationShortfalls.push('INSUFFICIENT_EFFECTIVE_WORK');
    }

    if (durationShortfalls.length > 0) {
      for (const f of durationShortfalls) flags.push(f);
      const decision = this.applyPolicyAction(
        policy?.insufficientHoursAction,
        policy?.automaticHalfDayEnabled === true,
      );
      if (decision.review) forceReview = true;
      if (decision.status) status = decision.status;
      leaveDeducted += decision.leaveDeducted;
      lwpDeducted += decision.lwpDeducted;
      if (decision.status || decision.review) reason = 'POLICY_DECISION_DEFERRED';
    }
    }

    if (context.calendar.override?.type === 'SPECIAL_WORKING_DAY' && reason === 'COMPLETE_WORKDAY') {
      reason = 'SPECIAL_WORKING_DAY_WORKED';
    }

    // An explicitly granted status is an approved decision and outranks the
    // evaluator's own reading, including any deferred policy question above.
    if (correction?.proposedStatus) {
      status = correction.proposedStatus as DailyAttendanceStatus;
      forceReview = false;
    }
    if (isCorrected) reason = 'CORRECTED_WORKDAY';
    // Leave HR gives in a register is approved leave: every page and report counts it so.
    if (registerStatus === 'LEAVE') reason = 'APPROVED_PAID_LEAVE';
    if (registerStatus === 'LWP') reason = 'APPROVED_UNPAID_LEAVE';

    return this.build({
      userId,
      businessDate,
      context,
      status,
      reason,
      flags,
      forceReview,
      punchInAt,
      punchOutAt,
      workedMinutes,
      breakMinutes,
      lateMinutes,
      // The two figures the duration rules above were evaluated against. Passed
      // through, not recomputed: this is the same presence span compared with
      // the same requirement, so a consumer can never disagree with the
      // judgment that produced the status.
      presenceMinutes: presenceSpanMinutes,
      requiredMinutes: requiredForDay,
      leaveDeducted,
      lwpDeducted,
      punchInEvidenceId: awayOnSheet ? null : punchIn?.id ?? null,
      punchOutEvidenceId: awayOnSheet ? null : punchOut?.id ?? null,
      workSessionIds,
      leaveRequestId: leave.leaveRequestId,
    });
  }

  // ───────────────────────────────────────────────────────────────────────
  // Helpers
  // ───────────────────────────────────────────────────────────────────────

  /**
   * Whether Start Work / End Work sessions may stand in for punches on a date.
   * `attendance_v2.punchEvidenceRequiredFrom` (yyyy-MM-dd) is the day photo +
   * location punches became compulsory: before it sessions COUNT, from it they
   * are NOT_EVIDENCE, and with no date set a session-only day goes to REVIEW.
   */
  private async sessionEvidenceRule(
    businessDate: string,
    client: any,
  ): Promise<'COUNTS' | 'NOT_EVIDENCE' | 'REVIEW'> {
    const row = await client.appSetting?.findUnique?.({ where: { key: ATTENDANCE_V2_SETTING_KEY } });
    return sessionEvidenceOn(businessDate, (row?.value as any)?.punchEvidenceRequiredFrom);
  }

  /**
   * Translates a configured PolicyDecisionAction into an outcome.
   *
   * REQUIRE_REVIEW is the default on both fields, so an undecided rule can only
   * ever produce a review. The two DEDUCT_* actions are recognised but NOT
   * executed: applying them means writing to leave balances, which is payroll
   * territory and out of scope for this wave — they route to review instead of
   * silently doing half the job.
   */
  private applyPolicyAction(
    action: string | undefined,
    automaticHalfDayEnabled: boolean,
  ): {
    review: boolean;
    status: DailyAttendanceStatus | null;
    leaveDeducted: number;
    lwpDeducted: number;
  } {
    const none = { review: false, status: null, leaveDeducted: 0, lwpDeducted: 0 };

    switch (action) {
      case 'NO_ACTION':
        return none;
      case 'MARK_HALF_DAY':
        // Explicitly gated: with automatic half-day off, a threshold must never
        // manufacture one, whatever the action says.
        return automaticHalfDayEnabled
          ? { ...none, status: 'HALF_DAY' }
          : { ...none, review: true };
      case 'MARK_ABSENT':
        return { ...none, status: 'ABSENT' };
      case 'MARK_LWP':
        return { ...none, status: 'LWP', lwpDeducted: 1 };
      case 'DEDUCT_HALF_PAID_LEAVE':
      case 'DEDUCT_FULL_PAID_LEAVE':
        return { ...none, review: true };
      case 'REQUIRE_REVIEW':
      default:
        return { ...none, review: true };
    }
  }

  /** Location and photo observations. NOT_ENFORCED is a policy fact, not a fault. */
  private collectEvidenceExceptions(evidence: any[], flags: AttendanceExceptionFlag[]) {
    for (const e of evidence) {
      switch (e.locationVerification) {
        case 'OUTSIDE_GEOFENCE':
          if (!flags.includes('LOCATION_OUTSIDE_GEOFENCE')) flags.push('LOCATION_OUTSIDE_GEOFENCE');
          break;
        case 'LOW_ACCURACY':
          if (!flags.includes('LOCATION_LOW_ACCURACY')) flags.push('LOCATION_LOW_ACCURACY');
          break;
        case 'UNAVAILABLE':
          if (!flags.includes('LOCATION_UNAVAILABLE')) flags.push('LOCATION_UNAVAILABLE');
          break;
        default:
          break; // VERIFIED and NOT_ENFORCED are both fine.
      }
      if (e.photoVerification && e.photoVerification !== 'CAPTURED') {
        if (!flags.includes('PHOTO_MISSING')) flags.push('PHOTO_MISSING');
      }
    }
  }

  /** Minutes past the shift start plus its grace window. Zero when on time. */
  private lateMinutes(context: DailyAttendanceContext, punchInAt: Date | null): number {
    const shift = context.shift;
    if (!shift || !punchInAt) return 0;

    // Shift start as a real instant in company time, via the time authority.
    const shiftStart = this.tva.companyInstantAt(context.businessDate, shift.startTime);
    if (!shiftStart) return 0;

    const allowedFrom = new Date(shiftStart.getTime() + (shift.graceMinutes ?? 0) * 60_000);

    const diffMs = punchInAt.getTime() - allowedFrom.getTime();
    if (diffMs <= 0) return 0;

    // The end of the grace window is inclusive only through its final exact
    // second. Any instant after it is late, even when less than a whole minute
    // has elapsed. Round a positive partial minute up so 10:30:01 is one late
    // minute rather than being silently treated as 10:30:00.
    return Math.ceil(diffMs / 60_000);
  }

  private provenanceOf(context: DailyAttendanceContext, extra: Partial<EvaluationProvenance>) {
    const s = context.sources;
    return {
      resolverVersion: context.resolverVersion,
      evaluatorVersion: EVALUATOR_VERSION,
      employeeProfileId: s.employeeProfileId,
      attendancePolicyId: s.attendancePolicyId,
      attendancePolicyVersion: s.attendancePolicyVersion,
      shiftPolicyId: s.shiftPolicyId,
      shiftPolicyVersion: s.shiftPolicyVersion,
      holidayCalendarId: s.resolvedHolidayCalendarId ?? s.holidayCalendarId,
      weeklyOffPolicyId: s.resolvedWeeklyOffPolicyId ?? s.weeklyOffPolicyId,
      holidayId: s.holidayId,
      businessDayOverrideId: s.businessDayOverrideId,
      leaveRequestId: null,
      punchInEvidenceId: null,
      punchOutEvidenceId: null,
      workSessionIds: [],
      ...extra,
    } as EvaluationProvenance;
  }

  private unofficial(
    userId: string,
    businessDate: string,
    context: DailyAttendanceContext,
    reason: AttendanceCalculationReason,
  ): DailyAttendanceResult {
    return {
      employeeId: userId,
      businessDate,
      official: false,
      status: null,
      // Blocked configuration is a review item for HR; exempt and not-employed
      // are simply not attendance situations.
      evaluationState: reason === 'CONTEXT_BLOCKED' ? 'NEEDS_REVIEW' : 'CALCULATED',
      calculationReason: reason,
      exceptionFlags: [],
      punchInAt: null,
      punchOutAt: null,
      workedMinutes: 0,
      breakMinutes: 0,
      lateMinutes: 0,
      // Null, not zero. Attendance does not apply to this person on this date,
      // or the context could not be resolved at all — so there is no presence
      // to measure and no requirement that governed it. A 540 here would invent
      // a bar for a day nobody was ever judged against.
      presenceMinutes: null,
      requiredMinutes: null,
      leaveDeducted: 0,
      lwpDeducted: 0,
      requiresReview: reason === 'CONTEXT_BLOCKED',
      blockingReasons: reason === 'CONTEXT_BLOCKED' ? (context.blockingReasons ?? []) : [],
      provenance: this.provenanceOf(context, {}),
      sourceFingerprint: '',
      evaluatedAt: this.tva.now(),
    };
  }

  private build(input: {
    userId: string;
    businessDate: string;
    context: DailyAttendanceContext;
    status: DailyAttendanceStatus;
    reason: AttendanceCalculationReason;
    flags: AttendanceExceptionFlag[];
    forceReview?: boolean;
    punchInAt?: Date | null;
    punchOutAt?: Date | null;
    workedMinutes?: number;
    breakMinutes?: number;
    lateMinutes?: number;
    // Both default to null, never 0: an unsupplied figure means the caller
    // could not measure it, and a zero would assert a shortfall instead.
    presenceMinutes?: number | null;
    requiredMinutes?: number | null;
    leaveDeducted?: number;
    lwpDeducted?: number;
    punchInEvidenceId?: string | null;
    punchOutEvidenceId?: string | null;
    workSessionIds?: string[];
    leaveRequestId?: string | null;
  }): DailyAttendanceResult {
    // Any exception at all means a human should look. Review is the safe
    // direction: it delays a decision instead of inventing one.
    const openQuestions = input.flags.filter((f) => !NON_REVIEW_FLAGS.includes(f));
    const requiresReview = input.forceReview === true || openQuestions.length > 0;
    const evaluationState: EvaluationState = requiresReview ? 'NEEDS_REVIEW' : 'CALCULATED';

    const provenance = this.provenanceOf(input.context, {
      leaveRequestId: input.leaveRequestId ?? null,
      punchInEvidenceId: input.punchInEvidenceId ?? null,
      punchOutEvidenceId: input.punchOutEvidenceId ?? null,
      workSessionIds: input.workSessionIds ?? [],
    });

    const result: DailyAttendanceResult = {
      employeeId: input.userId,
      businessDate: input.businessDate,
      official: true,
      status: input.status,
      evaluationState,
      calculationReason: input.reason,
      exceptionFlags: input.flags,
      punchInAt: input.punchInAt ?? null,
      punchOutAt: input.punchOutAt ?? null,
      workedMinutes: input.workedMinutes ?? 0,
      breakMinutes: input.breakMinutes ?? 0,
      lateMinutes: input.lateMinutes ?? 0,
      presenceMinutes: input.presenceMinutes ?? null,
      requiredMinutes: input.requiredMinutes ?? null,
      leaveDeducted: input.leaveDeducted ?? 0,
      lwpDeducted: input.lwpDeducted ?? 0,
      requiresReview,
      blockingReasons: [],
      provenance,
      sourceFingerprint: '',
      evaluatedAt: this.tva.now(),
    };

    result.sourceFingerprint = this.fingerprint(result);
    return result;
  }

  /**
   * Digest of everything that determined this result.
   *
   * `evaluatedAt` is deliberately excluded — it changes on every call, and a
   * fingerprint that always differs would defeat the idempotency check it
   * exists to serve.
   */
  private fingerprint(r: DailyAttendanceResult): string {
    const canonical = JSON.stringify({
      employeeId: r.employeeId,
      businessDate: r.businessDate,
      status: r.status,
      state: r.evaluationState,
      reason: r.calculationReason,
      flags: [...r.exceptionFlags].sort(),
      punchInAt: r.punchInAt?.toISOString() ?? null,
      punchOutAt: r.punchOutAt?.toISOString() ?? null,
      workedMinutes: r.workedMinutes,
      breakMinutes: r.breakMinutes,
      lateMinutes: r.lateMinutes,
      presenceMinutes: r.presenceMinutes,
      requiredMinutes: r.requiredMinutes,
      leaveDeducted: r.leaveDeducted,
      lwpDeducted: r.lwpDeducted,
      provenance: r.provenance,
      // Left out (undefined) without rules, so older digests stay the same.
      cut: r.cut,
    });
    return createHash('sha256').update(canonical).digest('hex');
  }

  /** Result -> DailyAttendance columns. */
  private toRow(r: DailyAttendanceResult) {
    return {
      status: r.status as DailyAttendanceStatus,
      punchInAt: r.punchInAt,
      punchOutAt: r.punchOutAt,
      workedMinutes: r.workedMinutes,
      breakMinutes: r.breakMinutes,
      lateMinutes: r.lateMinutes,
      leaveDeducted: r.leaveDeducted,
      lwpDeducted: r.lwpDeducted,
      calculationReason: r.calculationReason,
      evaluationState: r.evaluationState,
      evaluatorVersion: r.provenance.evaluatorVersion,
      resolverVersion: r.provenance.resolverVersion,
      evaluatedAt: r.evaluatedAt,
      exceptionFlags: r.exceptionFlags,
      sourceFingerprint: r.sourceFingerprint,
      employeeProfileId: r.provenance.employeeProfileId,
      attendancePolicyId: r.provenance.attendancePolicyId,
      attendancePolicyVersion: r.provenance.attendancePolicyVersion,
      shiftPolicyId: r.provenance.shiftPolicyId,
      shiftPolicyVersion: r.provenance.shiftPolicyVersion,
      holidayCalendarId: r.provenance.holidayCalendarId,
      weeklyOffPolicyId: r.provenance.weeklyOffPolicyId,
      holidayId: r.provenance.holidayId,
      businessDayOverrideId: r.provenance.businessDayOverrideId,
      leaveRequestId: r.provenance.leaveRequestId,
      punchInEvidenceId: r.provenance.punchInEvidenceId,
      punchOutEvidenceId: r.provenance.punchOutEvidenceId,
      workSessionIds: r.provenance.workSessionIds,
      policyVersion:
        r.provenance.attendancePolicyVersion != null
          ? String(r.provenance.attendancePolicyVersion)
          : null,
      ...(r.cut
        ? {
            cutUnits: r.cut.units,
            cutLeaveEligible: r.cut.leaveEligible,
            cutDetail: r.cut.detail as any,
            ruleVersionId: r.cut.ruleVersionId,
            decidedBy: r.cut.decidedBy,
            leaveType: r.cut.leaveType,
            halfDaySession: r.cut.halfDaySession,
          }
        : {}),
    };
  }
  private explicitHalfDay(input: {
    userId: string;
    businessDate: string;
    context: DailyAttendanceContext;
    leave: LeaveDayFacts;
    flags: AttendanceExceptionFlag[];
    punchInAt: Date | null;
    punchOutAt: Date | null;
    punchInEvidenceId: string | null;
    punchOutEvidenceId: string | null;
    workSessionIds: string[];
    workedMinutes: number;
    breakMinutes: number;
  }): DailyAttendanceResult {
    const { context, leave, punchInAt, punchOutAt } = input;
    const flags = [...input.flags];
    const policy = context.leavePolicy;
    const session = leave.halfDaySession;
    let presenceMinutes = 0;

    if (!punchInAt) flags.push('MISSING_PUNCH');
    if (!punchOutAt) flags.push('MISSING_PUNCH_OUT');
    if (!policy || !session) flags.push('HALF_DAY_SESSION_UNRESOLVED');

    if (policy && session && punchInAt) {
      const earliest = this.tva.companyInstantAt(
        input.businessDate,
        session === 'FIRST_HALF' ? policy.firstHalfInEarliest : policy.secondHalfInEarliest,
      );
      const latest = this.tva.companyInstantAt(
        input.businessDate,
        session === 'FIRST_HALF' ? policy.firstHalfInLatest : policy.secondHalfInLatest,
      );
      if (!earliest || !latest || punchInAt < earliest || punchInAt > latest) {
        flags.push('HALF_DAY_PUNCH_IN_OUTSIDE_WINDOW');
      }

      if (punchOutAt) {
        presenceMinutes = Math.max(
          0,
          Math.floor((punchOutAt.getTime() - punchInAt.getTime()) / 60_000),
        );
        // The leave policy's own first-half presence rule decides review.
        // Whether the half day is also short (under 4.5 h, either half) is
        // read from requiredMinutes below, without forcing a review.
        if (
          session === 'FIRST_HALF' &&
          presenceMinutes < policy.firstHalfRequiredPresenceMinutes
        ) {
          flags.push('HALF_DAY_INSUFFICIENT_PRESENCE');
        }
        if (session === 'SECOND_HALF') {
          const requiredOut = this.tva.companyInstantAt(
            input.businessDate,
            policy.secondHalfOutTime,
          );
          if (!requiredOut || punchOutAt < requiredOut) {
            flags.push('HALF_DAY_EARLY_PUNCH_OUT');
          }
        }
      }
    }

    return this.build({
      userId: input.userId,
      businessDate: input.businessDate,
      context,
      status: 'HALF_DAY',
      reason: 'APPROVED_HALF_DAY_LEAVE',
      flags,
      forceReview: flags.length > 0,
      punchInAt,
      punchOutAt,
      workedMinutes: input.workedMinutes,
      breakMinutes: input.breakMinutes,
      // `presenceMinutes` above is initialised to 0 and only assigned once BOTH
      // punches exist, so it is reported only in that case. Forwarding the
      // initial 0 would publish a measurement that was never taken.
      presenceMinutes: punchInAt && punchOutAt ? presenceMinutes : null,
      // A half day is complete at 4.5 hours, either half; under it the day is
      // a half day with short working hours.
      requiredMinutes: HALF_DAY_REQUIRED_MINUTES,
      leaveDeducted: leave.kind === 'HALF_DAY_PAID' ? 0.5 : 0,
      lwpDeducted: leave.kind === 'HALF_DAY_UNPAID' ? 0.5 : 0,
      punchInEvidenceId: input.punchInEvidenceId,
      punchOutEvidenceId: input.punchOutEvidenceId,
      workSessionIds: input.workSessionIds,
      leaveRequestId: leave.leaveRequestId,
    });
  }
}
