import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { TVAService } from '../../../common/services/tva.service';
import { AccessPolicyService } from '../../../common/services/access-policy.service';
import {
  EventLoggerService,
  OperationalAction,
} from '../../../common/services/event-logger.service';
import { EmployeeTimelineService } from '../../platform/attendance/timeline/employee-timeline.service';
import { NotificationEventService } from '../notifications/notification-event.service';
import { CompOffService } from './comp-off.service';
import {
  CompOffValidityPolicy,
  claimEligibility,
  defaultExpiry,
  mayDecide,
  mayExtend,
  mayTransition,
  resolveValidity,
  REFUSAL_REASON,
} from './comp-off-workflow';

/**
 * The comp off CLAIM workflow: an employee asks, a manager decides, and only a
 * decision creates entitlement.
 *
 * This EXTENDS CompOffService rather than replacing it. HR's manual grant stays
 * exactly where it was and keeps working; what is new is the path where the
 * employee starts the conversation. Both end in the same table, under the same
 * one-credit-per-source-day constraint, so neither can quietly double-grant
 * behind the other's back.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * DEPLOYMENT ORDER, NOT A FEATURE FLAG
 *
 * The flag below decides whether the ENDPOINTS answer. It does NOT make this
 * code safe against an unmigrated database, and nothing could: Prisma names
 * every scalar column it knows about in an ordinary read, so the moment the
 * schema declares comp_off_credits.grantedOn, a client that talks to a database
 * without that column fails on reads that used to work. The migration and this
 * code must ship together. The flag exists for the step after that -- turning
 * the workflow on deliberately once the schema is in place.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ClaimRefusal =
  | 'FEATURE_DISABLED'
  | 'MALFORMED_DATE'
  | 'FUTURE_DATE'
  | 'NOT_A_QUALIFYING_DAY'
  | 'BEFORE_JOINING'
  | 'AFTER_LEAVING'
  | 'UNKNOWN_JOINING_DATE'
  | 'ALREADY_CLAIMED'
  | 'ALREADY_CREDITED'
  | 'REASON_TOO_SHORT';

export class CompOffClaimError extends Error {
  constructor(public readonly refusal: ClaimRefusal, message: string) {
    super(message);
    this.name = 'CompOffClaimError';
  }
}

export type DecisionRefusal =
  | 'FEATURE_DISABLED'
  | 'REQUEST_NOT_FOUND'
  | 'ALREADY_DECIDED'
  | 'UNRESOLVED_VALIDITY_POLICY'
  | 'NO_LEAVE_POLICY'
  | 'CREDIT_ALREADY_EXISTS';

export class CompOffDecisionError extends Error {
  constructor(public readonly refusal: DecisionRefusal, message: string) {
    super(message);
    this.name = 'CompOffDecisionError';
  }
}

export interface SubmitClaimInput {
  /** The qualifying day worked, yyyy-MM-dd. */
  workedDate: string;
  reason: string;
}

export interface DecideInput {
  decision: 'APPROVE' | 'REJECT';
  note?: string | null;
}

export interface ExtensionInput {
  requestedExpiry: string;
  reason: string;
}

/** What the leave policy says about validity, plus why it might say nothing. */
interface ResolvedValidity {
  policy: CompOffValidityPolicy | null;
  leavePolicyId: string | null;
  /** Set when a credit cannot be dated at all. Never silently defaulted. */
  unresolved: 'NO_LEAVE_POLICY' | 'UNRESOLVED_VALIDITY_POLICY' | null;
  reason: string | null;
}

@Injectable()
export class CompOffRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly compOff: CompOffService,
    private readonly timeline: EmployeeTimelineService,
    private readonly accessPolicy: AccessPolicyService,
    private readonly eventLogger: EventLoggerService,
    private readonly notifications: NotificationEventService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Off unless somebody turned it on. New behaviour ships dark.
   *
   * Read on every call rather than cached at construction, so the switch does
   * not require a restart to take effect on a service that is already running.
   */
  isEnabled(): boolean {
    return String(this.config.get('COMP_OFF_REQUESTS_ENABLED') ?? '').toLowerCase() === 'true';
  }

  private assertEnabled() {
    if (!this.isEnabled()) {
      throw new CompOffClaimError(
        'FEATURE_DISABLED',
        'Comp off requests are not switched on yet. HR can still grant comp off directly.',
      );
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Validity policy
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * The validity rule that applies to this employee on this date.
   *
   * NOTHING IS DEFAULTED. An employee with no leave policy, or one whose policy
   * is half configured in months, produces `unresolved` -- and the approval is
   * refused rather than granting a credit whose expiry nobody could defend.
   * Quietly falling back to thirty days would put an invented rule into a
   * granted entitlement, which is precisely the failure the month fields were
   * added to prevent.
   */
  async resolveValidityFor(employeeId: string, businessDate: string): Promise<ResolvedValidity> {
    const profile = await this.timeline.findProfileOn(employeeId, businessDate);
    const leavePolicyId = profile?.assignedLeavePolicyId ?? null;

    if (!leavePolicyId) {
      return {
        policy: null,
        leavePolicyId: null,
        unresolved: 'NO_LEAVE_POLICY',
        reason:
          'This employee has no leave policy assigned on that date, so there is ' +
          'no rule saying how long a comp off credit would last. HR must assign ' +
          'one before the claim can be approved.',
      };
    }

    const row = await this.prisma.leavePolicy.findUnique({
      where: { id: leavePolicyId },
      select: {
        compOffExpiryDays: true,
        compOffDefaultValidityMonths: true,
        compOffMaximumTotalValidityMonths: true,
      },
    });

    if (!row) {
      return {
        policy: null,
        leavePolicyId,
        unresolved: 'NO_LEAVE_POLICY',
        reason: 'The leave policy assigned to this employee no longer exists.',
      };
    }

    const policy: CompOffValidityPolicy = {
      defaultValidityMonths: row.compOffDefaultValidityMonths,
      maximumTotalValidityMonths: row.compOffMaximumTotalValidityMonths,
      defaultValidityDays: row.compOffExpiryDays,
    };

    const resolution = resolveValidity(policy);
    if (resolution.unit === 'INVALID') {
      return {
        policy,
        leavePolicyId,
        unresolved: 'UNRESOLVED_VALIDITY_POLICY',
        reason: resolution.reason,
      };
    }

    return { policy, leavePolicyId, unresolved: null, reason: null };
  }

  /**
   * What the comp off screen needs before it renders anything.
   *
   * The validity rule comes back even when the claim workflow is OFF, because
   * credits granted by HR still exist and still expire, and the employee has no
   * other way to tell which of the two policy generations they are under.
   *
   * `problem` is populated rather than swallowed. A half-configured policy is a
   * thing the employee should see stated, not a screen that quietly shows the
   * legacy days figure as though it were the rule.
   */
  async workflowContext(actor: any) {
    const employeeId = actor?.id ?? actor?.sub;
    const today = this.tva.companyBusinessDate(this.tva.now());
    const enabled = this.isEnabled();

    if (!employeeId) return { enabled, validity: null, problem: null };

    const resolved = await this.resolveValidityFor(employeeId, today);
    return {
      enabled,
      // The raw configuration, so the screen states what is set rather than
      // what this service decided to do about it.
      validity: resolved.policy
        ? {
            defaultValidityMonths: resolved.policy.defaultValidityMonths ?? null,
            maximumTotalValidityMonths: resolved.policy.maximumTotalValidityMonths ?? null,
            defaultValidityDays: resolved.policy.defaultValidityDays ?? null,
          }
        : null,
      problem: resolved.unresolved ? resolved.reason : null,
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Claiming
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * An employee claims a day they worked.
   *
   * The claim is checked against the CALENDAR (was it a qualifying day) and
   * against EMPLOYMENT (were they employed then), but not against how long they
   * worked -- management has never defined that threshold, and inventing one
   * here would silently become policy.
   */
  async submit(actor: any, input: SubmitClaimInput) {
    this.assertEnabled();
    const employeeId = actor?.id ?? actor?.sub;
    if (!employeeId) throw new ForbiddenException('Not authenticated');

    const workedDate = String(input?.workedDate ?? '');
    if (!DATE_RE.test(workedDate)) {
      throw new CompOffClaimError('MALFORMED_DATE', 'workedDate must be a yyyy-MM-dd date');
    }
    const reason = String(input?.reason ?? '').trim();
    if (reason.length < 5) {
      throw new CompOffClaimError(
        'REASON_TOO_SHORT',
        'Say what you worked on. A manager deciding this needs more than a word.',
      );
    }

    // A day that has not happened cannot have been worked.
    const today = this.tva.companyBusinessDate(this.tva.now());
    if (workedDate > today) {
      throw new CompOffClaimError(
        'FUTURE_DATE',
        'That day has not happened yet. Claim it once you have worked it.',
      );
    }

    const facts = await this.timeline.resolveEmployeeOn(employeeId, workedDate);
    const eligibility = claimEligibility(
      new Date(`${workedDate}T00:00:00.000Z`),
      facts.employment.joiningDate ? new Date(`${facts.employment.joiningDate}T00:00:00.000Z`) : null,
      facts.employment.lastWorkingDate
        ? new Date(`${facts.employment.lastWorkingDate}T00:00:00.000Z`)
        : null,
    );
    if (eligibility) {
      throw new CompOffClaimError(eligibility, ELIGIBILITY_MESSAGE[eligibility]);
    }

    const qualification = await this.compOff.qualifyingSourceDay(employeeId, workedDate);
    if (!qualification.qualifies) {
      throw new CompOffClaimError(
        'NOT_A_QUALIFYING_DAY',
        `${workedDate} is an ordinary working day. Comp off is earned only on a ` +
          'Sunday, a 2nd or 4th Saturday, or an official company holiday.',
      );
    }

    // A day that already produced a credit cannot produce a second one, so a
    // claim for it would be answered by a refusal nobody needs to read.
    const existingCredit = await this.prisma.compOffCredit.findFirst({
      where: {
        employeeId,
        earnedFromBusinessDate: this.tva.companyDateOnly(
          new Date(`${workedDate}T00:00:00.000Z`),
        ),
      },
      select: { id: true },
    });
    if (existingCredit) {
      throw new CompOffClaimError(
        'ALREADY_CREDITED',
        'You already hold a comp off credit for that day.',
      );
    }

    try {
      const created = await this.prisma.compOffRequest.create({
        data: {
          employeeId,
          workedDate: this.tva.companyDateOnly(new Date(`${workedDate}T00:00:00.000Z`)),
          reason,
        },
      });

      this.eventLogger
        .log({
          actorId: employeeId,
          entityType: 'CompOffRequest',
          entityId: created.id,
          action: OperationalAction.COMP_OFF_GRANTED,
          metadata: {
            stage: 'CLAIM_SUBMITTED',
            workedDate,
            qualifyingReasons: qualification.reasons,
          },
        })
        .catch(() => {});

      await this.notifyDecider(employeeId, workedDate, created.id, facts);
      return created;
    } catch (err: any) {
      // The partial unique index owns this rule, so two claims racing for the
      // same day cannot both open -- the loser lands here rather than both
      // succeeding after each read an empty result.
      if (err?.code === 'P2002') {
        throw new CompOffClaimError(
          'ALREADY_CLAIMED',
          'You already have an open comp off claim for that day.',
        );
      }
      throw err;
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Deciding
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * A manager approves or rejects a claim.
   *
   * APPROVAL AND THE CREDIT ARE ONE TRANSACTION. Approving in one statement and
   * granting in another leaves a window where the employee has been told yes
   * and holds nothing; the database refuses an APPROVED row without a credit
   * attached, so even a crash between the two cannot leave that state behind.
   */
  async decide(actor: any, requestId: string, input: DecideInput) {
    this.assertEnabled();
    const decision = input?.decision;
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      throw new BadRequestException('decision must be APPROVE or REJECT');
    }

    const request = await this.prisma.compOffRequest.findUnique({ where: { id: requestId } });
    if (!request) {
      throw new CompOffDecisionError('REQUEST_NOT_FOUND', 'That comp off claim no longer exists.');
    }

    const workedDate = this.businessDateOf(request.workedDate);
    const facts = await this.timeline.resolveEmployeeOn(request.employeeId, workedDate);

    const verdict = mayDecide(
      {
        id: actor?.id ?? actor?.sub,
        isAdmin: this.accessPolicy.isAdmin(actor),
        isHrOrAdmin: this.accessPolicy.isHrOrAdmin(actor),
      },
      {
        employeeId: request.employeeId,
        reportingManagerId: facts.profile?.reportingManagerId ?? null,
      },
      'APPROVE_REQUEST',
    );
    if (!verdict.allowed) throw new ForbiddenException(verdict.reason ?? REFUSAL_REASON.NOT_AUTHORISED);

    if (!mayTransition(request.status, decision === 'APPROVE' ? 'APPROVED' : 'REJECTED')) {
      throw new CompOffDecisionError(
        'ALREADY_DECIDED',
        'This claim has already been decided. A decision is made once.',
      );
    }

    const actorId = actor?.id ?? actor?.sub;
    const note = (input?.note ?? '').trim() || null;
    const decidedAt = this.tva.now();

    if (decision === 'REJECT') {
      const updated = await this.prisma.compOffRequest.update({
        where: { id: requestId, status: 'PENDING' },
        data: { status: 'REJECTED', decidedById: actorId, decidedAt, decisionNote: note },
      });
      await this.afterDecision(updated, facts, actorId, 'REJECTED', workedDate);
      return updated;
    }

    // ── Approval ────────────────────────────────────────────────────────────
    //
    // The validity rule is resolved BEFORE the transaction opens and refused
    // outright if it cannot be. A credit whose expiry had to be guessed is
    // worse than no credit: nobody can later say what was promised.
    const validity = await this.resolveValidityFor(request.employeeId, workedDate);
    if (validity.unresolved) {
      throw new CompOffDecisionError(validity.unresolved, validity.reason ?? 'Validity unresolved.');
    }

    const grantedOn = this.tva.companyDateOnly(decidedAt);
    const expiresAt = defaultExpiry(grantedOn, validity.policy as CompOffValidityPolicy);
    if (!expiresAt) {
      // resolveValidityFor already refused every incoherent policy, so reaching
      // here means the two disagree. Refuse rather than grant something dateless.
      throw new CompOffDecisionError(
        'UNRESOLVED_VALIDITY_POLICY',
        'This leave policy does not produce a usable comp off expiry date.',
      );
    }

    let updated;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        const credit = await tx.compOffCredit.create({
          data: {
            employeeId: request.employeeId,
            earnedFromBusinessDate: request.workedDate,
            // THE GRANT DATE, not the worked date. A claim for 10 August
            // approved on 5 September is valid from 5 September.
            grantedOn,
            expiresAt,
            status: 'AVAILABLE',
          },
        });

        // Status and credit move in ONE statement, so the check constraint sees
        // a complete approval and never an approved row without a credit. The
        // status filter is the optimistic lock: a concurrent decision that got
        // here first leaves nothing to update, and P2025 aborts the whole
        // transaction with the credit it would have created.
        return tx.compOffRequest.update({
          where: { id: requestId, status: 'PENDING' },
          data: {
            status: 'APPROVED',
            decidedById: actorId,
            decidedAt,
            decisionNote: note,
            grantedCreditId: credit.id,
          },
          include: { grantedCredit: true },
        });
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        // comp_off_credits' own one-per-source-day constraint. HR may have
        // granted the same day by hand while this claim sat in the queue.
        throw new CompOffDecisionError(
          'CREDIT_ALREADY_EXISTS',
          'A comp off credit already exists for that day, so this claim cannot ' +
            'grant a second one. Reject it instead.',
        );
      }
      if (err?.code === 'P2025') {
        throw new CompOffDecisionError(
          'ALREADY_DECIDED',
          'This claim was decided by somebody else while you were deciding it.',
        );
      }
      throw err;
    }

    await this.afterDecision(updated, facts, actorId, 'APPROVED', workedDate);
    return updated;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Extension
  // ───────────────────────────────────────────────────────────────────────────

  /** An employee asks for a credit's expiry to move later. */
  async requestExtension(actor: any, creditId: string, input: ExtensionInput) {
    this.assertEnabled();
    const actorId = actor?.id ?? actor?.sub;

    const credit = await this.prisma.compOffCredit.findUnique({ where: { id: creditId } });
    if (!credit) {
      throw new CompOffDecisionError('REQUEST_NOT_FOUND', 'That comp off credit no longer exists.');
    }
    if (credit.employeeId !== actorId && !this.accessPolicy.isHrOrAdmin(actor)) {
      throw new ForbiddenException('You can only ask to extend your own comp off.');
    }

    const requestedExpiry = String(input?.requestedExpiry ?? '');
    if (!DATE_RE.test(requestedExpiry)) {
      throw new CompOffClaimError('MALFORMED_DATE', 'requestedExpiry must be a yyyy-MM-dd date');
    }
    const reason = String(input?.reason ?? '').trim();
    if (reason.length < 5) {
      throw new CompOffClaimError(
        'REASON_TOO_SHORT',
        'Say why the credit needs longer. Somebody has to decide it.',
      );
    }

    // The ceiling is checked at REQUEST time as well as at decision time, so an
    // employee is told immediately rather than waiting for a manager to
    // discover the ask was never possible.
    const validity = await this.resolveValidityFor(
      credit.employeeId,
      this.businessDateOf(credit.grantedOn),
    );
    if (validity.unresolved) {
      throw new CompOffDecisionError(validity.unresolved, validity.reason ?? 'Validity unresolved.');
    }
    const check = mayExtend(
      {
        status: credit.status,
        grantedOn: credit.grantedOn,
        currentExpiry: credit.expiresAt,
      },
      new Date(`${requestedExpiry}T00:00:00.000Z`),
      validity.policy as CompOffValidityPolicy,
    );
    if (!check.allowed) {
      throw new CompOffDecisionError('UNRESOLVED_VALIDITY_POLICY', check.reason ?? 'Refused.');
    }

    try {
      return await this.prisma.compOffExtensionRequest.create({
        data: {
          creditId,
          requestedById: actorId,
          requestedExpiry: this.tva.companyDateOnly(
            new Date(`${requestedExpiry}T00:00:00.000Z`),
          ),
          reason,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new CompOffClaimError(
          'ALREADY_CLAIMED',
          'There is already an open extension request for this comp off.',
        );
      }
      throw err;
    }
  }

  /**
   * A manager -- or an administrator -- decides an extension.
   *
   * Admin is admitted here and NOT for the original approval, because a credit
   * may need extending long after the manager who approved it has left. Self
   * decision stays refused for both, administrator included.
   */
  async decideExtension(actor: any, extensionId: string, input: DecideInput) {
    this.assertEnabled();
    const decision = input?.decision;
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      throw new BadRequestException('decision must be APPROVE or REJECT');
    }

    const ext = await this.prisma.compOffExtensionRequest.findUnique({
      where: { id: extensionId },
      include: { credit: true },
    });
    if (!ext) {
      throw new CompOffDecisionError(
        'REQUEST_NOT_FOUND',
        'That extension request no longer exists.',
      );
    }
    if (!mayTransition(ext.status, decision === 'APPROVE' ? 'APPROVED' : 'REJECTED')) {
      throw new CompOffDecisionError(
        'ALREADY_DECIDED',
        'This extension request has already been decided.',
      );
    }

    const grantedOnDate = this.businessDateOf(ext.credit.grantedOn);
    const facts = await this.timeline.resolveEmployeeOn(ext.credit.employeeId, grantedOnDate);

    const verdict = mayDecide(
      {
        id: actor?.id ?? actor?.sub,
        isAdmin: this.accessPolicy.isAdmin(actor),
        isHrOrAdmin: this.accessPolicy.isHrOrAdmin(actor),
      },
      {
        employeeId: ext.credit.employeeId,
        reportingManagerId: facts.profile?.reportingManagerId ?? null,
      },
      'APPROVE_EXTENSION',
    );
    if (!verdict.allowed) throw new ForbiddenException(verdict.reason ?? REFUSAL_REASON.NOT_AUTHORISED);

    const actorId = actor?.id ?? actor?.sub;
    const decidedAt = this.tva.now();
    const note = (input?.note ?? '').trim() || null;
    // What the credit actually had at this moment, which is not necessarily
    // what it had when the extension was asked for.
    const previousExpiry = ext.credit.expiresAt;

    if (decision === 'REJECT') {
      return this.prisma.compOffExtensionRequest.update({
        where: { id: extensionId, status: 'PENDING' },
        data: {
          status: 'REJECTED',
          decidedById: actorId,
          decidedAt,
          decisionNote: note,
          previousExpiry,
        },
      });
    }

    // Re-checked at decision time. The policy may have changed, and the credit
    // may have been spent or extended since the ask.
    const validity = await this.resolveValidityFor(ext.credit.employeeId, grantedOnDate);
    if (validity.unresolved) {
      throw new CompOffDecisionError(validity.unresolved, validity.reason ?? 'Validity unresolved.');
    }
    const check = mayExtend(
      {
        status: ext.credit.status,
        grantedOn: ext.credit.grantedOn,
        currentExpiry: previousExpiry,
      },
      ext.requestedExpiry,
      validity.policy as CompOffValidityPolicy,
    );
    if (!check.allowed) {
      throw new CompOffDecisionError('UNRESOLVED_VALIDITY_POLICY', check.reason ?? 'Refused.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.compOffCredit.update({
        where: { id: ext.creditId },
        data: {
          expiresAt: ext.requestedExpiry,
          // Only the FIRST extension records the original. A second one must
          // not overwrite it, or the record of what was originally agreed is
          // lost after the credit is extended twice.
          originalExpiresAt: ext.credit.originalExpiresAt ?? previousExpiry,
          extendedById: actorId,
          extendedAt: decidedAt,
          extensionReason: ext.reason,
        },
      });
      return tx.compOffExtensionRequest.update({
        where: { id: extensionId, status: 'PENDING' },
        data: {
          status: 'APPROVED',
          decidedById: actorId,
          decidedAt,
          decisionNote: note,
          previousExpiry,
        },
      });
    });

    this.eventLogger
      .log({
        actorId,
        entityType: 'CompOffCredit',
        entityId: ext.creditId,
        action: OperationalAction.COMP_OFF_GRANTED,
        metadata: {
          stage: 'EXTENSION_APPROVED',
          previousExpiry,
          newExpiry: ext.requestedExpiry,
          ceiling: check.ceiling,
          reason: ext.reason,
        },
      })
      .catch(() => {});

    await this.notifyEmployee(
      ext.credit.employeeId,
      'Comp off extended',
      `Your comp off is now valid until ${this.businessDateOf(ext.requestedExpiry)}.`,
      ext.creditId,
    );
    return result;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Reading
  // ───────────────────────────────────────────────────────────────────────────

  async listMine(actorId: string) {
    return this.prisma.compOffRequest.findMany({
      where: { employeeId: actorId },
      orderBy: [{ requestedAt: 'desc' }],
      include: { grantedCredit: true },
    });
  }

  /**
   * The claims this actor is entitled to decide.
   *
   * Scoped by the reporting-manager relation on the attendance profile, not by
   * role: being a manager somewhere is not authority over everybody.
   */
  async listAwaitingMyDecision(actorId: string) {
    const managed = await this.prisma.employeeAttendanceProfile.findMany({
      where: { reportingManagerId: actorId },
      select: { userId: true },
      distinct: ['userId'],
    });
    const ids = managed.map((m) => m.userId).filter((id) => id !== actorId);
    if (ids.length === 0) return [];
    return this.prisma.compOffRequest.findMany({
      where: { employeeId: { in: ids }, status: 'PENDING' },
      orderBy: [{ requestedAt: 'asc' }],
      include: { employee: { select: { id: true, name: true, email: true } } },
    });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Notification
  // ───────────────────────────────────────────────────────────────────────────

  /** Tells the person who has to decide that there is something to decide. */
  private async notifyDecider(
    employeeId: string,
    workedDate: string,
    requestId: string,
    facts: any,
  ) {
    const managerId = facts?.profile?.reportingManagerId ?? null;
    if (!managerId || managerId === employeeId) return;
    try {
      const employee = await this.prisma.user.findUnique({
        where: { id: employeeId },
        select: { name: true },
      });
      await this.notifications.sendNotification(managerId, 'teamLeaveApply', {
        title: `Comp off claim: ${employee?.name ?? 'An employee'}`,
        message: `${employee?.name ?? 'An employee'} claims they worked ${workedDate}.`,
        type: 'INFO' as any,
        link: '/leave',
        entityId: requestId,
        entityType: 'COMP_OFF_REQUEST',
      });
    } catch {
      /* a notification never fails the claim */
    }
  }

  /**
   * HR is TOLD, not asked.
   *
   * Management put the decision with the manager, who knows whether the work
   * happened. HR carries the consequence -- the balance, the payroll impact --
   * so they learn of every outcome without being made a second approver.
   */
  private async afterDecision(
    request: any,
    facts: any,
    actorId: string,
    outcome: 'APPROVED' | 'REJECTED',
    workedDate: string,
  ) {
    this.eventLogger
      .log({
        actorId,
        entityType: 'CompOffRequest',
        entityId: request.id,
        action: OperationalAction.COMP_OFF_GRANTED,
        metadata: {
          stage: `CLAIM_${outcome}`,
          workedDate,
          employeeId: request.employeeId,
          grantedCreditId: request.grantedCreditId ?? null,
        },
      })
      .catch(() => {});

    await this.notifyEmployee(
      request.employeeId,
      outcome === 'APPROVED' ? 'Comp off approved' : 'Comp off claim rejected',
      outcome === 'APPROVED'
        ? `Your claim for ${workedDate} was approved.`
        : `Your claim for ${workedDate} was not approved.` +
          (request.decisionNote ? ` Reason: ${request.decisionNote}` : ''),
      request.id,
    );

    try {
      const hr = await this.prisma.user.findMany({
        where: { isHR: true, isActive: true },
        select: { id: true },
      });
      const employee = await this.prisma.user.findUnique({
        where: { id: request.employeeId },
        select: { name: true },
      });
      for (const person of hr) {
        if (person.id === actorId) continue; // they already know; they did it
        await this.notifications.sendNotification(person.id, 'teamLeaveApply', {
          title: `Comp off ${outcome.toLowerCase()}: ${employee?.name ?? 'An employee'}`,
          message:
            `${employee?.name ?? 'An employee'}'s comp off claim for ${workedDate} ` +
            `was ${outcome.toLowerCase()}.`,
          type: 'INFO' as any,
          link: '/leave',
          entityId: request.id,
          entityType: 'COMP_OFF_REQUEST',
        });
      }
    } catch {
      /* never fail a decision because a notification did */
    }
  }

  private async notifyEmployee(
    employeeId: string,
    title: string,
    message: string,
    entityId: string,
  ) {
    try {
      await this.notifications.sendNotification(employeeId, 'leaveApproved', {
        title,
        message,
        type: 'INFO' as any,
        link: '/leave',
        entityId,
        entityType: 'COMP_OFF_REQUEST',
      });
    } catch {
      /* never fail an operation because a notification did */
    }
  }

  /** A @db.Date value back to the 'yyyy-MM-dd' the rest of the system speaks. */
  private businessDateOf(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}

const ELIGIBILITY_MESSAGE: Record<string, string> = {
  BEFORE_JOINING: 'That day is before you joined the company.',
  AFTER_LEAVING: 'That day is after your last working day.',
  UNKNOWN_JOINING_DATE:
    'Your joining date is not on record, so employment on that day cannot be ' +
    'confirmed. HR must set it before this claim can be made.',
};
