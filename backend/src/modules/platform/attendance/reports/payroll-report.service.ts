import { createHash } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { SettingsService } from '../../settings/settings.service';
import { MonthlyAttendanceReportService } from '../console/export/monthly-attendance-report.service';
import {
  payrollCounts,
  reconcilePayrollWithRegister,
  registerCounts,
  type PayrollRegisterReconciliation,
} from './payroll-register-reconciliation';
import { EmailService } from '../../email/email.service';
import {
  monthTotals,
  summarise,
  toRegisterRow,
  type DayFacts,
  type EmployeeMeta,
} from './payroll-aggregation';
import {
  buildPayrollWorkbook,
  reportFingerprint,
  workbookFilename,
  workbookToBuffer,
} from './payroll-workbook';
import { lockAttendanceMonth } from '../evaluation/attendance-month-lock';
import { gatherPopulation, PAYROLL_RULE_PHASE4, ruleVersionFor, RuleVersion, unresolvedSetup } from './payroll-population';
import { RemediationException } from '../../../../common/remediation/remediation.exception';
import { buildRemediation } from '../../../../common/remediation/remediation.serializer';

/**
 * Monthly attendance close and the payroll workbook Finance receives.
 *
 * The lifecycle is OPEN -> REVIEWING -> FINALIZED -> SENT. A preview may be
 * generated at any time and changes nothing; HR starts the review explicitly,
 * only HR finalising (from OPEN or REVIEWING) turns it into a payroll input,
 * and only an explicit send delivers it. FINALIZED and SENT never move back.
 *
 * NOTHING IS SENT BECAUSE A MONTH ENDED. There is no scheduler here on purpose:
 * an automatic dispatch would email unreviewed attendance to Finance as though
 * it were settled, which is the failure this whole workflow exists to prevent.
 */

/** The AppSetting key holding the Finance recipients. Never a literal address. */
export const RECIPIENT_SETTING_KEY = 'attendance.payrollReportRecipient';

/**
 * Who the finalized report goes to.
 *
 * One TO and several CC, because the three parties have different jobs: the
 * accountant processes payroll from it, the head of finance reviews, and HR
 * owns the attendance being reported. Sending to all three as TO would blur
 * whose action is expected.
 *
 * Configured, never hardcoded — a leaver on this list must be changeable
 * without a deploy.
 */
export interface ReportRecipients {
  to: string;
  cc: string[];
}

/**
 * The close row as every caller outside this module sees it.
 *
 * The stored column is `reportSha256`, which is a V1 legacy name: the value is
 * the SHA-256 of the canonical report DATA, not of the .xlsx file. The name is
 * renamed here, once, at the boundary -- so a UI, a log line or somebody
 * reading an audit trail in six months cannot reasonably conclude it
 * identifies the exact attachment bytes, because it does not.
 */
export function toCloseView(row: any) {
  if (!row) return null;
  const { reportSha256, ...rest } = row;
  return { ...rest, reportDataFingerprint: reportSha256 ?? null };
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface PreviewResult {
  month: string;
  status: string;
  totals: ReturnType<typeof monthTotals>;
  summaries: ReturnType<typeof summarise>[];
  /**
   * SHA-256 of the canonical report DATA -- see reportFingerprint(). Named so
   * it cannot be mistaken for a digest of the workbook the caller downloads.
   */
  reportDataFingerprint: string;
  /** Size of the actual .xlsx that would be downloaded or sent. */
  reportByteSize: number;
  /** Phase 4. */
  reportRuleVersion?: string | null;
  unresolvedSetup?: unknown;
  employmentRecordReview?: unknown[];
  unresolvedAckRequired?: boolean;
  /**
   * P1-8: where this payroll summary and the monthly register count the same
   * days differently. Read-only; null when the register could not be built.
   */
  registerReconciliation?: PayrollRegisterReconciliation | null;
}

import {
  DELIVERY_SENT,
  attachmentFileName,
  deliveryStatusFor,
  idempotencyKeyFor,
  firstAttemptStamp,
  mayContactProvider,
  type DeliveryResult,
} from './finance-handoff';

@Injectable()
export class PayrollReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly accessPolicy: AccessPolicyService,
    private readonly eventLogger: EventLoggerService,
    private readonly settings: SettingsService,
    private readonly email: EmailService,
    // Always provided by Nest; absent only in hand-built tests.
    @Optional() private readonly registerReport?: MonthlyAttendanceReportService,
  ) {}

  /**
   * Compares this payroll summary with the monthly register for the same month
   * (P1-8). Changes neither: which rules payroll should follow is undecided.
   * A register that cannot be built (e.g. unresolved calendar) gives null,
   * never a failed preview.
   */
  private async registerReconciliation(
    actor: any,
    month: string,
    rendered: { people: Array<{ userId: string; name: string }>; summaries: ReturnType<typeof summarise>[] },
  ): Promise<PayrollRegisterReconciliation | null> {
    if (!this.registerReport) return null;
    try {
      const register = await this.registerReport.register(actor, { month });
      return reconcilePayrollWithRegister(
        register.employees.map((e: any) => ({ userId: e.userId, name: e.name, counts: registerCounts(e) })),
        rendered.people.map((p, i) => ({ ...p, counts: payrollCounts(rendered.summaries[i]) })),
      );
    } catch {
      return null;
    }
  }

  private assertHr(actor: any) {
    if (!this.accessPolicy.isHrOrAdmin(actor)) {
      throw new ForbiddenException('Only HR or an administrator can work with payroll attendance');
    }
  }

  private assertMonth(month: string) {
    if (!MONTH_RE.test(month ?? '')) {
      throw new BadRequestException('month must be formatted yyyy-MM');
    }
  }

  private bounds(month: string) {
    const from = `${month}-01`;
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from, to: `${month}-${String(last).padStart(2, '0')}` };
  }

  /**
   * Gathers the month's facts.
   *
   * Punch sources come from the evidence rows rather than being inferred: a
   * manual recovery, a phone punch and a web punch are three different claims
   * about how attendance was established, and Finance is entitled to see which.
   */
  private monthRange(month: string) {
    const { from, to } = this.bounds(month);
    return {
      gte: this.tva.companyDateOnly(new Date(`${from}T00:00:00.000Z`)),
      lte: this.tva.companyDateOnly(new Date(`${to}T00:00:00.000Z`)),
    };
  }

  /**
   * Phase 4: unresolved setup-pending leave and the employment-record review
   * list for the CURRENT rules. Shown on the preview; acknowledged at finalize.
   */
  async unresolvedFor(month: string) {
    const { gte, lte } = this.monthRange(month);
    const population = await gatherPopulation(this.prisma, gte, lte, PAYROLL_RULE_PHASE4);
    const summary = await unresolvedSetup(this.prisma, gte, lte, population.employees);
    return { unresolvedSetup: summary, employmentRecordReview: population.employmentRecordReview };
  }

  private async gather(month: string, rule: RuleVersion = PAYROLL_RULE_PHASE4) {
    const { gte, lte } = this.monthRange(month);

    // Phase 4: active users plus everyone whose employment overlaps the month
    // (mid-month leavers). A month finalized before Phase 4 keeps the legacy
    // active-only population so its stored fingerprint stays stable.
    const { employees } = await gatherPopulation(this.prisma, gte, lte, rule);
    const ids = employees.map((e) => e.id);

    const [records, evidence, regularizations, leaves, sessions] = await Promise.all([
      this.prisma.dailyAttendance.findMany({
        where: { userId: { in: ids }, date: { gte, lte } },
        orderBy: [{ userId: 'asc' }, { date: 'asc' }],
      }),
      this.prisma.attendancePunchEvidence.findMany({
        where: { userId: { in: ids }, businessDate: { gte, lte } },
        select: { id: true, source: true, photoAssetId: true },
      }),
      this.prisma.attendanceRegularization.findMany({
        where: { userId: { in: ids }, date: { gte, lte } },
        select: { id: true, entrySource: true },
      }),
      this.prisma.leaveRequest.findMany({
        where: { userId: { in: ids }, status: 'APPROVED' },
        select: { id: true, type: true },
      }),
      this.prisma.workSession.findMany({
        where: { userId: { in: ids }, date: { gte, lte } },
        orderBy: { createdAt: 'desc' },
        select: { userId: true, date: true, closureReason: true },
      }),
    ]);

    const evidenceById = new Map(evidence.map((e) => [e.id, e]));
    const closureByUserDate = new Map<string, string | null>();
    for (const session of sessions) {
      const key = `${session.userId}:${session.date.toISOString().slice(0, 10)}`;
      if (!closureByUserDate.has(key)) closureByUserDate.set(key, session.closureReason ?? null);
    }
    const recoveryIds = new Set(
      regularizations.filter((r) => r.entrySource === 'MANUAL_RECOVERY').map((r) => r.id),
    );
    const leaveTypeById = new Map(leaves.map((l) => [l.id, l.type as string]));

    const meta: EmployeeMeta[] = employees.map((e) => ({
      id: e.id,
      employeeId: e.employeeId,
      name: e.name,
      department: e.department?.name ?? null,
    }));

    const facts: DayFacts[] = records.map((r) => ({
      userId: r.userId,
      date: r.date.toISOString().slice(0, 10),
      status: r.status,
      evaluationState: r.evaluationState,
      punchInAt: r.punchInAt?.toISOString() ?? null,
      punchOutAt: r.punchOutAt?.toISOString() ?? null,
      punchInSource: r.punchInEvidenceId ? (evidenceById.get(r.punchInEvidenceId)?.source ?? null) : null,
      punchOutSource: r.punchOutEvidenceId ? (evidenceById.get(r.punchOutEvidenceId)?.source ?? null) : null,
      punchInEvidenceId: r.punchInEvidenceId,
      punchInHasImage: r.punchInEvidenceId ? Boolean(evidenceById.get(r.punchInEvidenceId)?.photoAssetId) : false,
      punchOutEvidenceId: r.punchOutEvidenceId,
      punchOutHasImage: r.punchOutEvidenceId ? Boolean(evidenceById.get(r.punchOutEvidenceId)?.photoAssetId) : false,
      closureReason: closureByUserDate.get(`${r.userId}:${r.date.toISOString().slice(0, 10)}`) ?? null,
      workedMinutes: r.workedMinutes,
      breakMinutes: r.breakMinutes,
      lateMinutes: r.lateMinutes,
      leaveDeducted: r.leaveDeducted,
      lwpDeducted: r.lwpDeducted,
      leaveType: r.leaveRequestId ? (leaveTypeById.get(r.leaveRequestId) ?? null) : null,
      exceptionFlags: r.exceptionFlags ?? [],
      regularizationId: r.lastRegularizationId ?? null,
      viaManualRecovery: r.lastRegularizationId
        ? recoveryIds.has(r.lastRegularizationId)
        : false,
      // Session span is not stored on the record; the register reports it as
      // unavailable rather than substituting worked minutes for it.
      sessionSpanMinutes: null,
    }));

    return { meta, facts };
  }

  /**
   * Builds the workbook and its hash.
   *
   * Regenerating deterministically is what makes the stored hash meaningful: at
   * send time the file is rebuilt and compared, so data that changed after
   * finalisation is caught rather than quietly delivered.
   */
  private async render(month: string, close: any, actorLabel: string) {
    const { meta, facts } = await this.gather(month, ruleVersionFor(close));
    const byUser = new Map<string, DayFacts[]>();
    for (const f of facts) {
      const list = byUser.get(f.userId) ?? [];
      list.push(f);
      byUser.set(f.userId, list);
    }

    const summaries = meta.map((e) => summarise(e, byUser.get(e.id) ?? []));
    const register = meta.flatMap((e) =>
      (byUser.get(e.id) ?? []).map((d) => toRegisterRow(e, d, 540)),
    );

    const wb = buildPayrollWorkbook({
      month,
      companyLabel: 'TechnoEdge',
      summaries,
      register,
      // Fixed for a finalized month so the cover sheet reads the same however
      // often it is regenerated; a live clock would print a different
      // "generated at" on every download of an already-closed month.
      generatedAt: close?.finalizedAt ?? new Date(0),
      generatedBy: actorLabel,
      finalizedAt: close?.finalizedAt ?? null,
      finalizedBy: close?.finalizedBy?.name ?? null,
    });

    const buffer = await workbookToBuffer(wb);
    return {
      buffer,
      summaries,
      // Same order as summaries, for the register reconciliation.
      people: meta.map((e) => ({ userId: e.id, name: e.name })),
      totals: monthTotals(summaries, facts),
      // Over the DATA, not the file bytes: an XLSX is a ZIP and its entry
      // headers carry clock timestamps, so file hashes are not reproducible.
      dataFingerprint: reportFingerprint({ month, summaries, register }),
    };
  }

  /**
   * The canonical render for a month, always built from the PERSISTED row.
   *
   * Finalization and delivery must describe the same DATA or the fingerprint
   * comparison compares nothing. Deriving the metadata from two different
   * places -- the actor at finalization, the row at send -- made the two renders
   * differ by a name and the guard fired on every send.
   *
   * Reading the row both times removes the possibility by construction.
   */
  private async renderCanonical(month: string) {
    const close = await this.prisma.attendanceMonthClose.findUnique({
      where: { month },
      include: { finalizedBy: { select: { name: true } } },
    });
    return this.render(month, close, (close as any)?.finalizedBy?.name ?? 'HR');
  }

  /**
   * A preview. Read-only: looking at a month changes no state, so dashboards
   * and repeated reads cannot start a close. HR starts it with startReview().
   */
  async preview(actor: any, month: string): Promise<PreviewResult> {
    this.assertHr(actor);
    this.assertMonth(month);

    const close = await this.prisma.attendanceMonthClose.findUnique({
      where: { month },
      include: { finalizedBy: { select: { name: true } } },
    });
    const rendered = await this.render(month, close, actor?.name ?? 'HR');

    this.eventLogger
      .log({
        actorId: actor?.id ?? actor?.sub,
        entityType: 'AttendanceMonthClose',
        entityId: month,
        action: 'PAYROLL_REPORT_GENERATED',
        metadata: { month, employees: rendered.totals.employees },
      })
      .catch(() => {});

    const frozen = close?.status === 'FINALIZED' || close?.status === 'SENT';
    return {
      month,
      status: close?.status ?? 'OPEN',
      totals: rendered.totals,
      summaries: rendered.summaries,
      reportDataFingerprint: rendered.dataFingerprint,
      reportByteSize: rendered.buffer.length,
      reportRuleVersion: ruleVersionFor(close),
      // A frozen month shows what was acknowledged; an open one shows today's.
      ...(frozen
        ? { unresolvedSetup: (close as any)?.unresolvedSummary ?? null, employmentRecordReview: [] }
        : await this.unresolvedFor(month)),
      unresolvedAckRequired: await this.ackRequired(),
      registerReconciliation: await this.registerReconciliation(actor, month, rendered),
    };
  }

  /**
   * HR marks that the close of a month has begun: OPEN -> REVIEWING. An explicit
   * POST, so no read can do it. Never moves a FINALIZED or SENT month, and runs
   * under the same month lock as finalize() so the two cannot interleave.
   */
  async startReview(actor: any, month: string) {
    this.assertHr(actor);
    this.assertMonth(month);

    const started = await this.prisma.$transaction(async (tx) => {
      await lockAttendanceMonth(tx, month);
      const existing = await tx.attendanceMonthClose.findUnique({ where: { month } });
      if (existing && existing.status !== 'OPEN') return false;
      await tx.attendanceMonthClose.upsert({
        where: { month },
        create: { month, status: 'REVIEWING' },
        update: { status: 'REVIEWING' },
      });
      return true;
    });

    if (started) {
      this.eventLogger
        .log({
          actorId: actor?.id ?? actor?.sub,
          entityType: 'AttendanceMonthClose',
          entityId: month,
          action: 'PAYROLL_REVIEW_STARTED',
          fromState: 'OPEN',
          toState: 'REVIEWING',
        })
        .catch(() => {});
    }
    return this.status(actor, month);
  }

  private async ackRequired(): Promise<boolean> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: 'payroll.unresolvedAckRequired' }, select: { value: true } });
    return row?.value === true;
  }

  /** The workbook itself, for download. */
  async download(actor: any, month: string) {
    this.assertHr(actor);
    this.assertMonth(month);

    const close = await this.prisma.attendanceMonthClose.findUnique({
      where: { month },
      include: { finalizedBy: { select: { name: true } } },
    });
    const rendered = await this.render(month, close, actor?.name ?? 'HR');

    return {
      buffer: rendered.buffer,
      filename: workbookFilename(month, Boolean(close?.finalizedAt)),
    };
  }

  /**
   * HR accepts the month as the payroll input.
   *
   * The counts are derived here, from the data, and stored. A client-supplied
   * employee or unresolved count would let the number that justifies a payroll
   * run be supplied by the thing being justified.
   *
   * Unresolved days do NOT block finalisation: company policy may legitimately
   * accept them. They are counted, stored and shown, so accepting them is a
   * decision somebody made rather than something that happened quietly.
   */
  async finalize(actor: any, month: string, acknowledgeUnresolved?: { fingerprint?: string }) {
    this.assertHr(actor);
    this.assertMonth(month);
    const ackRequired = await this.ackRequired();

    await this.prisma.$transaction(async (tx) => {
    // THE MONTH IS HELD FOR THE WHOLE CLOSE.
    //
    // Not a formality. Between marking the month FINALIZED and fingerprinting
    // the render of it, a correction committing in that window would be
    // included in the fingerprint -- so the digest would match attendance that
    // changed after the month was declared closed, and send()'s staleness
    // check would pass on a report it should have refused. Holding the month
    // across both statements is what makes the fingerprint mean what it says.
    await lockAttendanceMonth(tx, month);

    const existing = await tx.attendanceMonthClose.findUnique({ where: { month } });
    if (existing?.status === 'FINALIZED' || existing?.status === 'SENT') {
      // Reopening a finalized month is not designed for V1. Failing closed is
      // correct: silently re-finalising would change what Finance was told was
      // approved, with no record that it happened.
      throw new ForbiddenException(
        `${month} is already ${existing.status.toLowerCase()}. Reopening a finalized month is not supported.`,
      );
    }

    const finalizedAt = this.tva.now();
    const finalizedById = actor?.id ?? actor?.sub;

    // Phase 4: unresolved setup-pending leave must be acknowledged exactly as
    // it stands now (matching fingerprint), never invented into an outcome.
    const { unresolvedSetup: unresolved } = await this.unresolvedFor(month);
    const acknowledged = !!acknowledgeUnresolved?.fingerprint && acknowledgeUnresolved.fingerprint === unresolved.fingerprint;
    if (ackRequired && unresolved.items.length > 0 && !acknowledged) {
      throw new RemediationException(
        buildRemediation('PAYROLL_UNRESOLVED_ACK_REQUIRED', { details: { unresolvedEmployees: unresolved.employees, unresolvedSettlements: unresolved.settlements } }),
        409,
        undefined,
        { unresolvedSetup: unresolved },
      );
    }

    // Persist the finalization FIRST, then fingerprint the canonical render of
    // what was persisted. Fingerprinting before the row exists digests a report
    // built from different metadata than the one send() will rebuild.
    const marked = {
      status: 'FINALIZED' as const, finalizedById, finalizedAt, reportRuleVersion: PAYROLL_RULE_PHASE4,
      unresolvedSummary: unresolved as any,
      ...(acknowledged && unresolved.items.length > 0 ? { unresolvedAcknowledgedById: finalizedById, unresolvedAcknowledgedAt: finalizedAt } : {}),
    };
    await tx.attendanceMonthClose.upsert({
      where: { month },
      create: { month, ...marked },
      update: marked,
    });

    const rendered = await this.renderCanonical(month);

    const close = await tx.attendanceMonthClose.update({
      where: { month },
      data: {
        employeeCount: rendered.totals.employees,
        unresolvedDays: rendered.totals.unresolvedDays,
        employeesWithUnresolved: rendered.totals.employeesWithUnresolved,
        // Column name is V1 legacy; the value is the DATA fingerprint.
        reportSha256: rendered.dataFingerprint,
        // This one really is about the file: the size of the .xlsx built above.
        reportByteSize: rendered.buffer.length,
      },
    });

    this.eventLogger
      .log({
        actorId: actor?.id ?? actor?.sub,
        entityType: 'AttendanceMonthClose',
        entityId: month,
        action: 'PAYROLL_MONTH_FINALIZED',
        fromState: existing?.status ?? 'OPEN',
        toState: 'FINALIZED',
        metadata: {
          month,
          employees: rendered.totals.employees,
          unresolvedDays: rendered.totals.unresolvedDays,
          reportDataFingerprint: rendered.dataFingerprint,
        },
      })
      .catch(() => {});
    },
    // The render inside this transaction builds a workbook for the whole
    // company, which comfortably outlives Prisma's 5s default.
    { timeout: 120_000, maxWait: 15_000 });

    // DELIVERY RUNS OUTSIDE THE LOCK, AND MUST.
    //
    // send() takes the same month lock in its own transaction. Advisory locks
    // are held by a session, and Prisma gives a nested $transaction a different
    // pooled connection -- so calling send() from inside the block above would
    // have it wait on a lock its own caller is holding, until the statement
    // timeout. A deadlock built out of two correct-looking functions.
    //
    // Committing first is also the honest order: finalization is complete and
    // durable before anything is emailed, and if a correction slips in between
    // the two, send() re-renders under its own lock and refuses the now-stale
    // report. That refusal is the system working.
    //
    // Best-effort on purpose. A send failure must not undo a finalization that
    // is already correct, so it is recorded as FAILED and left retryable rather
    // than thrown from here.
    try {
      await this.send(actor, month);
    } catch {
      /* recorded on the row as FAILED; the caller reads it from status */
    }

    return this.status(actor, month);
  }

  /**
   * The configured recipients, or null when none is usable.
   *
   * Tolerates the older shape where the setting held a bare address string, so
   * a value saved before CC existed still works rather than silently blocking
   * a month close.
   */
  async recipients(): Promise<ReportRecipients | null> {
    const value = await this.settings.get(RECIPIENT_SETTING_KEY).catch(() => null);

    const to =
      typeof value === 'string' ? value : ((value as any)?.to ?? (value as any)?.email ?? null);
    if (typeof to !== 'string' || !EMAIL_RE.test(to)) return null;

    const rawCc = Array.isArray((value as any)?.cc) ? (value as any).cc : [];
    const cc = rawCc
      .filter((e: any) => typeof e === 'string' && EMAIL_RE.test(e))
      // Copying the TO address into CC would deliver twice to one inbox.
      .filter((e: string) => e.toLowerCase() !== to.toLowerCase());

    return { to, cc: Array.from(new Set(cc.map((e: string) => e.toLowerCase()))) };
  }

  async setRecipients(actor: any, input: { to: string; cc?: string[] }) {
    this.assertHr(actor);

    const to = (input?.to ?? '').trim();
    if (!EMAIL_RE.test(to)) {
      throw new BadRequestException('Enter a valid address for the accountant');
    }

    const cc = (input?.cc ?? []).map((e) => (e ?? '').trim()).filter(Boolean);
    const bad = cc.find((e) => !EMAIL_RE.test(e));
    if (bad) throw new BadRequestException(`"${bad}" is not a valid email address`);

    await this.settings.set(
      RECIPIENT_SETTING_KEY,
      { to, cc },
      actor?.id ?? actor?.sub,
    );
    return { to, cc };
  }

  /**
   * Delivers the finalized workbook to Finance.
   *
   * Explicit: nothing here runs on a schedule. The report is rebuilt and its
   * DATA fingerprint compared against what was finalized, so attendance
   * corrected after finalisation is caught rather than delivered under the old
   * approval. The question is whether the attendance changed, never whether
   * two ZIP writers happened to agree on a timestamp.
   *
   * A failed send leaves the month FINALIZED with deliveryStatus FAILED. It is
   * never recorded as SENT, so a retry is possible and the record never claims
   * a delivery that did not happen.
   */
  async send(actor: any, month: string) {
    this.assertHr(actor);
    this.assertMonth(month);

    return this.prisma.$transaction(async (tx) => {
    // THE MONTH IS HELD FROM THE STALENESS CHECK THROUGH TO SENT.
    //
    // The fingerprint comparison below is the last thing standing between a
    // changed month and Finance. Without the lock, a correction committing
    // between that check and the status write would be delivered inside the
    // report and then recorded as SENT -- with the check having already passed.
    // The guard would have run, correctly, one moment too early.
    await lockAttendanceMonth(tx, month);

    const close = await tx.attendanceMonthClose.findUnique({
      where: { month },
      include: { finalizedBy: { select: { name: true } } },
    });
    if (!close) throw new NotFoundException(`${month} has not been prepared yet`);
    // ALREADY DELIVERED IS REFUSED HERE, BEFORE THE PROVIDER IS REACHED.
    //
    // Resend's idempotency key collapses a retry of the same report inside a
    // 24-hour window, and that is worth having -- but it is a safety net for
    // retries, not a licence to call send() again next week and rely on the
    // provider to remember. A month that has been delivered is refused locally.
    //
    // FAILED and UNKNOWN both remain retryable, and both reuse the same key.
    // For UNKNOWN that is exactly what settles the ambiguity: if the first
    // attempt did reach Resend, the retry is collapsed rather than delivered.
    const gate = mayContactProvider(close, this.tva.now());
    if (!gate.allowed) {
      throw new ForbiddenException(gate.reason ?? `${month} cannot be sent`);
    }

    const people = await this.recipients();
    if (!people) {
      throw new BadRequestException(
        'No Finance recipient is configured. Set one before sending the payroll report.',
      );
    }

    const rendered = await this.renderCanonical(month);
    // close.reportSha256 is the stored DATA fingerprint (V1 column name).
    if (close.reportSha256 && rendered.dataFingerprint !== close.reportSha256) {
      throw new ForbiddenException(
        'Attendance has changed since this month was finalized, so the report no longer matches ' +
          'what was approved. Re-finalizing a closed month is not supported in this version.',
      );
    }

    // THE ATTEMPT IS RECORDED BEFORE THE PROVIDER IS CONTACTED, NOT AFTER.
    //
    // What is being timed is when we first TRIED, which is the thing the
    // idempotency window is measured from. Stamping it after the outcome would
    // date the attempt by when it finished -- and for the case that matters, a
    // request that hung and eventually failed, that is the wrong end.
    //
    // firstAttemptStamp keeps any existing value. A retry must never move it:
    // sliding the window forward on every attempt would mean it never expires.
    const attemptAt = this.tva.now();
    const firstAttemptAt = firstAttemptStamp(close.deliveryFirstAttemptAt, attemptAt);
    if (!close.deliveryFirstAttemptAt) {
      await tx.attendanceMonthClose.update({
        where: { month },
        data: { deliveryFirstAttemptAt: firstAttemptAt },
      });
    }

    const filename = attachmentFileName(month);

    // Identifies the REPORT, not the attempt: the month close plus the
    // fingerprint of the attendance it was finalized from. A retry of the same
    // report therefore presents the same key. Generating a fresh id per attempt
    // is the bug this exists to prevent.
    const idempotencyKey = idempotencyKeyFor({
      monthCloseId: close.id,
      reportSha256: close.reportSha256,
    });

    // The transport is written to classify its own failures and never throw.
    // Wrapped anyway: if it ever did, an uncaught throw here would abandon the
    // transaction with NOTHING recorded about the attempt -- and "no record"
    // reads as "never tried", which is the one thing it is not.
    let delivery: DeliveryResult;
    try {
      delivery = await this.email.sendPayrollAttendanceReport(
        people.to,
        people.cc,
        month,
        filename,
        rendered.buffer,
        {
          month,
          finalizedAt: close.finalizedAt ?? null,
          finalizedByName: (close as any).finalizedBy?.name ?? null,
          reference: close.id,
          employees: close.employeeCount ?? 0,
          unresolvedDays: close.unresolvedDays ?? 0,
          employeesWithUnresolved: close.employeesWithUnresolved ?? 0,
        },
        idempotencyKey,
      );
    } catch (error: any) {
      // Unknown, not failed. The request may have reached the provider.
      delivery = { outcome: 'UNKNOWN', reason: error?.message ?? 'transport threw' };
    }
    const delivered = delivery.outcome === 'SENT';

    const updated = await tx.attendanceMonthClose.update({
      where: { month },
      data: delivered
        ? {
            status: 'SENT',
            // Copied at send time: changing the setting next month must not
            // rewrite who an already-sent report went to. The CC list is
            // recorded alongside it so "who received this" is answerable from
            // the row rather than from the mail provider.
            recipientEmail: [people.to, ...people.cc].join(', '),
            sentAt: this.tva.now(),
            deliveryStatus: DELIVERY_SENT,
          }
        : // REJECTED means nothing was sent and a retry is safe. UNKNOWN means we
          // genuinely do not know -- the status stays FINALIZED either way, but
          // the two are recorded distinctly so nobody treats an ambiguous
          // delivery as a confirmed failure.
          { deliveryStatus: deliveryStatusFor(delivery.outcome) },
    });

    this.eventLogger
      .log({
        actorId: actor?.id ?? actor?.sub,
        entityType: 'AttendanceMonthClose',
        entityId: month,
        action: delivered ? 'PAYROLL_REPORT_SENT' : 'PAYROLL_REPORT_SEND_FAILED',
        fromState: 'FINALIZED',
        toState: delivered ? 'SENT' : 'FINALIZED',
        metadata: {
          month,
          to: people.to,
          cc: people.cc,
          reportDataFingerprint: close.reportSha256,
          // The outcome as the provider left it, and the key that identifies
          // this report -- so a duplicate investigation can be answered from
          // the event stream rather than from the mail provider's dashboard.
          deliveryOutcome: delivery.outcome,
          deliveryReason: delivery.reason ?? null,
          providerMessageId: delivery.providerId ?? null,
          idempotencyKey,
        },
      })
      .catch(() => {});

    if (!delivered) {
      throw new BadRequestException(
        'The report could not be delivered. The month remains finalized — you can retry.',
      );
    }
    return toCloseView({ ...updated, finalizedBy: close.finalizedBy });
    },
    // Wider than the finalize window: this one renders the workbook AND waits
    // on the mail provider. Delivery and the SENT write have to be inside the
    // same held month, or a correction lands between them.
    { timeout: 180_000, maxWait: 15_000 });
  }

  async status(actor: any, month: string) {
    this.assertHr(actor);
    this.assertMonth(month);
    const row = await this.prisma.attendanceMonthClose.findUnique({
      where: { month },
      include: { finalizedBy: { select: { name: true } } },
    });
    return toCloseView(row);
  }
}
