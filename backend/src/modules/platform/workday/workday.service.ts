import { Injectable, Logger, NotFoundException, ForbiddenException, BadRequestException, ConflictException, Optional } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AccessPolicyService } from '../../../common/services/access-policy.service';
import { EventLoggerService, OperationalAction } from '../../../common/services/event-logger.service';
import { TimezoneUtil, DEFAULT_COMPANY_TIMEZONE } from '../../../common/utils/timezone.util';
import { calculateWorkdayRuntime } from './workday.calculation';
import { buildCompanyDateTimeUtc, autoCloseConsentDue } from './workday.policy.helper';
import { TicketLedgerService, LEDGER_PAUSE_REASONS, ticketLogSessionScope } from '../../operations/tickets/ticket-ledger.service';
import { NotificationEventService } from '../../operations/notifications/notification-event.service';
import { NotificationType, Prisma } from '@prisma/client';
import { formatInTimeZone } from 'date-fns-tz';

import { AttendanceAuthorityService } from '../../../common/services/attendance-authority.service';
import { TVAService } from '../../../common/services/tva.service';
import { isPunchedInSession, ticketCreationState } from '../../../common/services/active-workday-policy.service';
import { CompOffService } from '../../operations/leave/comp-off.service';
import { OperationalHierarchyScopeService } from '../../../common/services/operational-hierarchy-scope.service';
import { viewDepartmentOf, viewDepartmentPeopleWhere } from '../../../common/services/view-scope';
import { createPlannedMeetingTicket, meetingApprovalLink } from './meeting-tickets';

// Combined daily allowance for all break types (lunch + restroom + tea + other).
// Soft policy only — usage beyond this is reported via exceededBreakMinutes, never blocked.
const DAILY_BREAK_ALLOWANCE_MINUTES = 60;

/**
 * A workday change plus the employee-timer change it requires (pause on break /
 * idle / end day, resume on start / break end / resume), in one transaction.
 */
const WORKDAY_TIMER_TRANSACTION = { maxWait: 10_000, timeout: 20_000 };

/** BreakLog.source of a break started from the idle prompt (the person was IDLE). */
export const BREAK_FROM_IDLE_SOURCE = 'MANUAL_BREAK_FROM_IDLE';

export type BreakEndOrigin = 'USER_RESUME' | 'MEETING_JOIN' | 'MEETING_LEAVE' | 'MEETING_CANCEL';

export type BreakEndContext = {
  origin?: BreakEndOrigin;
  ipAddress?: string;
  userAgent?: string;
  actorContext?: string;
};

export interface FinalizeWorkSessionOptions {
  effectiveEndAt: Date;
  terminalStatus: 'LOGGED_OUT' | 'AUTO_CLOSED';
  closureReason: string;
  autoClosedAt?: Date;
  actorUserId?: string;
  eventSource: 'manual' | 'system';
  attendanceEventType: string;
  eventMetadata?: Record<string, any>;
  ticketPauseReason: string;
}

type AutoCancelledLeave = {
  id: string;
  type: string;
  startDate: Date;
  endDate: Date;
};

@Injectable()
export class WorkdayService {
  private readonly logger = new Logger(WorkdayService.name);

  constructor(
    private prisma: PrismaService,
    private accessPolicy: AccessPolicyService,
    private eventLogger: EventLoggerService,
    private ticketLedger: TicketLedgerService,
    private notificationEventService: NotificationEventService,
    private attendanceAuthority: AttendanceAuthorityService,
    private tva: TVAService,
    @Optional() private compOff?: CompOffService,
    @Optional() private hierarchyScope?: OperationalHierarchyScopeService,
    @Optional() private events?: EventEmitter2,
  ) {}

  async getHistory(userId: string, requester: any) {
    const targetUser = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true, department: true },
    });
    if (!targetUser) throw new NotFoundException('User not found');
    const canView = await this.accessPolicy.canViewUser(requester, targetUser);
    if (!canView) throw new ForbiddenException('You do not have permission to view this user\'s work history');

    const sessions = await this.prisma.workSession.findMany({
      where: {
        userId,
        NOT: {
          status: 'LOGGED_IN',
          startWorkAt: null,
          totalWorkMinutes: 0,
        },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 90,
      include: {
        breakLogs: { orderBy: { startAt: 'asc' } },
      },
    });

    const grouped = new Map<string, any>();
    const currentCompanyDateStr = formatInTimeZone(this.tva.now(), DEFAULT_COMPANY_TIMEZONE, 'yyyy-MM-dd');

    for (const session of sessions) {
      const isLoginOnlyArtifact =
        session.status === 'LOGGED_IN' &&
        !session.startWorkAt &&
        (session.totalWorkMinutes || 0) === 0;

      if (isLoginOnlyArtifact) continue;

      const sessionStart = session.startWorkAt;

      const dateStr = session.date instanceof Date
        ? formatInTimeZone(session.date, 'UTC', 'yyyy-MM-dd')
        : String(session.date).split('T')[0];

      if (!grouped.has(dateStr)) {
        grouped.set(dateStr, {
          companyDate: dateStr,
          firstStartTime: sessionStart ?? null,
          lastEndTime: session.logoutAt,
          sessionCount: 0,
          autoClosedCount: 0,
          totalWorkMinutes: 0,
          totalBreakMinutes: 0,
          netWorkMinutes: 0,
          status: 'NOT_STARTED',
          closureReasons: new Set<string>(),
          hasOpenSession: false,
          hasSuspiciousDuration: false,
          needsReview: false,
          sessions: [],
        });
      }

      const summary = grouped.get(dateStr)!;
      summary.sessionCount += 1;
      if (session.autoClosed) summary.autoClosedCount += 1;

      const workMins = session.totalWorkMinutes || 0;
      const breakMins = session.totalBreakMinutes || 0;
      summary.totalWorkMinutes += workMins;
      summary.totalBreakMinutes += breakMins;
      summary.netWorkMinutes += workMins;

      if (session.closureReason) summary.closureReasons.add(session.closureReason);

      if (!session.logoutAt && session.startWorkAt) summary.hasOpenSession = true;

      if (sessionStart && (!summary.firstStartTime || sessionStart < summary.firstStartTime)) {
        summary.firstStartTime = sessionStart;
      }

      if (session.logoutAt && (!summary.lastEndTime || session.logoutAt > summary.lastEndTime)) {
        summary.lastEndTime = session.logoutAt;
      }

      summary.sessions.push(session);
    }

    const result = Array.from(grouped.values()).map(summary => {
      summary.closureReasons = Array.from(summary.closureReasons);
      if (summary.netWorkMinutes > 960) summary.hasSuspiciousDuration = true;

      const isToday = summary.companyDate === currentCompanyDateStr;

      if (summary.hasSuspiciousDuration) {
        summary.status = 'NEEDS_REVIEW';
        summary.needsReview = true;
      } else if (summary.hasOpenSession) {
        if (isToday) {
          const openSession = summary.sessions.find((s: any) => !s.logoutAt && s.startWorkAt);
          summary.status = openSession?.status || 'WORKING';
        } else {
          summary.status = 'NEEDS_REVIEW';
          summary.needsReview = true;
        }
      } else {
        if (summary.autoClosedCount > 0) {
          summary.status = 'AUTO_CLOSED';
        } else {
          summary.status = 'ENDED';
        }
      }

      summary.isToday = isToday;

      return summary;
    });

    return result.sort((a, b) => b.companyDate.localeCompare(a.companyDate)).slice(0, 7);
  }

  private getTodayDate(): Date {
    return this.tva.companyDateOnly();
  }

  private isClosedSession(session: any): boolean {
    return !!session?.logoutAt || ['LOGGED_OUT', 'AUTO_CLOSED'].includes(session?.status);
  }

  private isOpenSession(session: any): boolean {
    return !!session && !this.isClosedSession(session);
  }

  private isOpenWorkSession(session: any): boolean {
    return this.isOpenSession(session) && ['WORKING', 'ON_BREAK', 'IDLE', 'LOGGED_IN'].includes(session.status);
  }

  /**
   * The database half of starting a workday, runnable inside a caller's
   * transaction.
   *
   * Extracted so an attendance punch can commit the session start and its
   * immutable evidence together. The rules are unchanged, byte for byte: a
   * closed latest session means a NEW session linked by continuationOfSessionId
   * (which is what keeps the original startWorkAt intact), a LOGGED_IN session
   * is promoted using `startWorkAt ?? now`, and anything else that is not an
   * open working session is refused.
   *
   * Notifications and audit deliberately stay OUT of here: they are post-commit
   * side effects, and firing them from inside a transaction that later rolls
   * back would announce a workday that never started.
   */
  async startWorkInTransaction(tx: Prisma.TransactionClient, userId: string) {
    const today = this.getTodayDate();
    const now = this.tva.now();

    await this.closeStalePreviousDaySessions(tx, userId, today, now);

    const latestSession = await tx.workSession.findFirst({
      where: { userId, date: today },
      orderBy: { createdAt: 'desc' },
    });

    let session = latestSession;
    const shouldCreateSession = !session || this.isClosedSession(session);
    const wasAutoClosed = !!session && (session.status === 'AUTO_CLOSED' || session.autoClosed);

    if (shouldCreateSession) {
      session = await this.attendanceAuthority.createWorkSession({
        userId,
        date: today,
        loginAt: now,
        startWorkAt: now,
        status: 'WORKING',
        ...(latestSession ? { continuationOfSessionId: latestSession.id } : {}),
      }, tx);
    } else if (session.status === 'LOGGED_IN') {
      session = await this.attendanceAuthority.updateWorkSession(session.id, {
        status: 'WORKING',
        startWorkAt: session.startWorkAt ?? now,
        loginAt: session.loginAt ?? now,
      }, tx);
    } else if (!this.isOpenWorkSession(session)) {
      throw new Error('No active session');
    }

    await tx.attendanceEvent.create({
      data: { userId, workSessionId: session!.id, eventType: 'START_WORK', source: 'manual' },
    });

    await this.attendanceAuthority.setUserStatus(userId, 'WORKING', now, tx);

    // Starting real work is stronger evidence than an approved plan to be
    // absent. Cancel every approved request covering today in the SAME
    // transaction as the work session, so the employee can never be both
    // WORKING and on approved leave. Paid balances are derived from approved
    // requests, while Comp Off uses explicit credits which must be released.
    const autoCancelledLeaves = await this.autoCancelApprovedLeaveForWorkday(tx, userId, today);

    // Next-day / next-session auto resume of the ticket the worker's day (not
    // the ticket) paused, in this same transaction: the ledger re-checks the
    // session it now sees as WORKING, and a resume failure rolls the workday
    // start back rather than leaving the person WORKING with a stranded timer.
    await this.ticketLedger.resumeAfterWorkdayStart(userId, tx);

    return { session: session!, wasAutoClosed, autoCancelledLeaves };
  }

  private async autoCancelApprovedLeaveForWorkday(
    tx: Prisma.TransactionClient,
    userId: string,
    businessDate: Date,
  ): Promise<AutoCancelledLeave[]> {
    // A few isolated legacy consumers provide a deliberately narrow
    // transaction facade. A real Prisma transaction always exposes the leave
    // delegate; the fallback simply means there is no leave domain to cancel.
    if (!tx.leaveRequest) return [];
    const candidates = await tx.leaveRequest.findMany({
      where: {
        userId,
        status: 'APPROVED',
        startDate: { lte: this.tva.companyDayEnd(businessDate) },
        endDate: { gte: this.tva.companyDayStart(businessDate) },
      },
      select: { id: true, type: true, startDate: true, endDate: true },
    });
    const cancelled: AutoCancelledLeave[] = [];

    for (const candidate of candidates) {
      await tx.$queryRaw`SELECT id FROM "leave_requests" WHERE id = ${candidate.id} FOR UPDATE`;
      const changed = await tx.leaveRequest.updateMany({
        where: { id: candidate.id, userId, status: 'APPROVED' },
        data: { status: 'CANCELLED' },
      });
      if (changed.count !== 1) continue;

      await tx.compOffCredit.updateMany({
        where: { leaveRequestId: candidate.id, status: 'USED' },
        data: { status: 'AVAILABLE', usedAt: null, leaveRequestId: null },
      });
      // An unlocked leave-only materialisation can be safely regenerated from
      // the newly recorded work evidence. Locked rows remain immutable; the
      // calendar still gives the live work session precedence.
      await tx.dailyAttendance.deleteMany({
        where: {
          userId,
          date: businessDate,
          locked: false,
          status: { in: ['LEAVE', 'LWP'] },
        },
      });
      cancelled.push(candidate);
    }
    return cancelled;
  }

  /**
   * A previous day's workday that is still open (no punch out, and the
   * scheduler's auto-close has not reached it yet) is closed before today's
   * starts, exactly as the scheduler would close it: at that day's policy
   * autoCloseTime (never later than now), reason AUTO_CLOSE / ticket SYSTEM.
   * Without this, yesterday's still-running ticket segment would carry on into
   * today, and a late auto-close would then cut the clock under today's work.
   */
  private async closeStalePreviousDaySessions(
    tx: Prisma.TransactionClient,
    userId: string,
    today: Date,
    now: Date,
  ) {
    const stale = await tx.workSession.findMany({
      where: { userId, logoutAt: null, date: { lt: today } },
      orderBy: { createdAt: 'asc' },
    });
    if (!stale?.length) return;

    const policySetting = await tx.appSetting.findUnique({ where: { key: 'workday_policy' } });
    const policy = (policySetting?.value as any) ?? null;
    // Same timezone as the scheduler's stale-session close: the company timezone.
    const timezone = this.tva.companyTimezone();
    const autoCloseTime = policy?.autoCloseTime || '23:59';

    for (const s of stale) {
      const dayStr = formatInTimeZone(s.loginAt ?? s.createdAt, timezone, 'yyyy-MM-dd');
      const cutoff = buildCompanyDateTimeUtc(dayStr, autoCloseTime, timezone);
      const effectiveEndAt = cutoff.getTime() > now.getTime() ? now : cutoff;
      await this.finalizeWorkSessionInTransaction(tx, s.id, {
        effectiveEndAt,
        terminalStatus: 'AUTO_CLOSED',
        closureReason: 'AUTO_CLOSE',
        autoClosedAt: now,
        eventSource: 'system',
        attendanceEventType: 'AUTO_CLOSE',
        ticketPauseReason: LEDGER_PAUSE_REASONS.SYSTEM,
      });
      await tx.attendanceEvent.create({
        data: {
          userId,
          workSessionId: s.id,
          eventType: 'AUTO_CLOSE',
          source: 'system',
          metadata: { reason: 'closed at next workday start' },
        },
      });
    }
  }

  /**
   * Post-commit side effects of a workday start. Shared by the public
   * startWork() and by the attendance punch orchestrator, so both announce a
   * start the same way -- and only once it is real.
   */
  async afterWorkStarted(
    userId: string,
    session: any,
    wasAutoClosed: boolean,
    autoCancelledLeaves: AutoCancelledLeave[] = [],
  ) {
    // Tell meetings that this person's work is now running (owner, 2026-11-26): anyone who
    // accepted a running meeting before starting work joins it now. Both Start Work and the
    // attendance punch-in come through here.
    this.events?.emit('workday.started', { userId });

    if (wasAutoClosed) {
      try {
        await this.notificationEventService.sendNotification(userId, 'system', {
          title: 'Workday resumed',
          message: 'Your workday has been resumed and will be counted with your previous session for today.',
          type: NotificationType.SUCCESS,
          link: '/dashboard',
          entityType: 'WORKDAY',
          entityId: session.id,
        });
      } catch (_e) {}
    }

    this.eventLogger.log({
      actorId: userId,
      entityType: 'WorkdaySession',
      entityId: session.id,
      action: OperationalAction.WORKDAY_STARTED,
    }).catch(() => {});

    for (const leave of autoCancelledLeaves) {
      this.eventLogger.log({
        actorId: userId,
        entityType: 'LeaveRequest',
        entityId: leave.id,
        action: OperationalAction.LEAVE_CANCELLED,
        fromState: 'APPROVED',
        toState: 'CANCELLED (work started)',
      }).catch(() => {});
      const date = formatInTimeZone(session.startWorkAt ?? this.tva.now(), DEFAULT_COMPANY_TIMEZONE, 'd MMM yyyy');
      try {
        await this.notificationEventService.sendNotification(userId, 'system', {
          title: 'Approved leave cancelled',
          message: `Your ${String(leave.type).replaceAll('_', ' ').toLowerCase()} leave was cancelled automatically because you started work on ${date}.`,
          type: NotificationType.INFO,
          link: '/dashboard',
          entityType: 'LEAVE',
          entityId: leave.id,
        });
      } catch (_e) {}
    }
  }

  async startWork(userId: string) {
    const { session, wasAutoClosed, autoCancelledLeaves } = await this.prisma.$transaction(
      (tx) => this.startWorkInTransaction(tx, userId),
      WORKDAY_TIMER_TRANSACTION,
    );
    await this.afterWorkStarted(userId, session, wasAutoClosed, autoCancelledLeaves);
    return { session, message: 'Workday started' };
  }

  async endWork(userId: string) {
    const today = this.getTodayDate();
    const now = this.tva.now();

    const session = await this.prisma.workSession.findFirst({
      where: { userId, date: today },
      orderBy: { createdAt: 'desc' },
      include: { breakLogs: true },
    });

    if (!session) return { message: 'No session found' };

    if (this.isClosedSession(session)) {
      return {
        session,
        summary: {
          totalWorkMinutes: session.totalWorkMinutes ?? 0,
          totalBreakMinutes: session.totalBreakMinutes ?? 0,
        },
      };
    }

    // Quick meetings without details no longer stop End Day (owner, 2026-11-26): the
    // person can still fill them in later; until then that time is not counted as a
    // meeting, and the Meeting button shows how many are waiting.

    const options: FinalizeWorkSessionOptions = {
      effectiveEndAt: now,
      terminalStatus: 'LOGGED_OUT',
      closureReason: 'ENDED_BY_USER',
      actorUserId: userId,
      eventSource: 'manual',
      attendanceEventType: 'LOGOUT',
      ticketPauseReason: 'LOGOUT',
    };
    // Session close, ticket-timer pause and the user's LOGGED_OUT status commit
    // together; the closure audit follows once they have.
    const openMeetingIds = session.breakLogs
      .filter((b: any) => !b.endAt && b.breakType === 'MEETING' && b.meetingId)
      .map((b: any) => b.meetingId as string);
    const result = await this.finalizeWorkSessionWithPresence(session.id, options, 'LOGGED_OUT');
    // End Day during a meeting: the meeting is recorded up to now and ends for this person.
    await this.leaveMeetingsOnEndDay(userId, openMeetingIds, now);

    return {
      session: result.session,
      summary: { totalWorkMinutes: result.totalWorkMinutes, totalBreakMinutes: result.totalBreakMinutes },
    };
  }

  // Single shared closer for every Workday session-ending path (manual
  // endWork, policy auto-stop, stale/midnight auto-close, idle auto-logout).
  // The corruption-prone core — break-closing, totals, terminal fields,
  // ticket-log pause — runs inside one Prisma transaction; audit events fire
  // after commit so a logging failure can never roll back a real closure.
  //
  // Idempotency: a session that is already terminal AND has no open breaks
  // AND has no active ticket logs is a true no-op (zero writes). A session
  // that is already terminal but still has leftover open breaks / active
  // ticket logs / stale totals (e.g. a session closed by a pre-fix bug) is
  // reconciled — breaks closed, totals recomputed, logs paused — but its
  // existing status/logoutAt/closureReason are preserved rather than
  // overwritten, and no duplicate closure audit event is emitted.
  /**
   * The database half of closing a session, runnable inside a caller's
   * transaction.
   *
   * This is the SAME body that finalizeWorkSession has always executed --
   * lifted out unchanged so an attendance punch can commit the finalization and
   * its immutable evidence together. Row lock, break closing, totals, terminal
   * fields and ticket-log pausing all behave exactly as before.
   */
  async finalizeWorkSessionInTransaction(
    tx: Prisma.TransactionClient,
    sessionId: string,
    options: FinalizeWorkSessionOptions,
  ) {
    {
      // Row lock so two concurrent finalizer calls for the same session
      // serialize instead of racing on the terminal-field write below —
      // matches this repo's existing tx.$queryRaw usage (tickets.service.ts).
      await tx.$queryRaw`SELECT id FROM "work_sessions" WHERE id = ${sessionId} FOR UPDATE`;

      const session = await tx.workSession.findUnique({
        where: { id: sessionId },
        include: { breakLogs: true },
      });
      if (!session) throw new NotFoundException('Work session not found');

      const wasAlreadyTerminal = this.isClosedSession(session);
      const hasOpenBreaks = session.breakLogs.some((b) => !b.endAt);
      // Only this session's live segments: a segment running in the user's newer
      // session is none of this closure's business.
      const activeTicketLogCount = await tx.ticketTimeLog.count({
        where: {
          userId: session.userId,
          endedAt: null,
          ...ticketLogSessionScope(session.id, session.logoutAt ?? options.effectiveEndAt),
        },
      });

      if (wasAlreadyTerminal && !hasOpenBreaks && activeTicketLogCount === 0) {
        return {
          session,
          totalWorkMinutes: session.totalWorkMinutes,
          totalBreakMinutes: session.totalBreakMinutes,
          didClose: false,
          userId: session.userId,
        };
      }

      // An already-terminal session's own recorded logoutAt is authoritative
      // and must never move during a reconciliation pass — only a still-open
      // session gets this call's cutoff (clamped to never precede startWorkAt).
      let effectiveEndAt = session.logoutAt ?? options.effectiveEndAt;
      if (!session.logoutAt && session.startWorkAt && effectiveEndAt.getTime() < session.startWorkAt.getTime()) {
        effectiveEndAt = session.startWorkAt;
      }

      let totalBreakMinutes = 0;
      for (const b of session.breakLogs) {
        if (b.endAt) {
          if (b.breakType !== 'MEETING') totalBreakMinutes += b.durationMinutes ?? 0;
          continue; // never touch an already-closed break
        }
        const clampedEnd = b.startAt.getTime() > effectiveEndAt.getTime() ? b.startAt : effectiveEndAt;
        const durationMinutes = Math.max(0, Math.floor((clampedEnd.getTime() - b.startAt.getTime()) / 60000));
        await tx.breakLog.update({
          where: { id: b.id },
          data: { endAt: clampedEnd, durationMinutes },
        });
        if (b.breakType !== 'MEETING') totalBreakMinutes += durationMinutes;
      }

      let totalWorkMinutes = 0;
      if (session.startWorkAt) {
        const elapsed = Math.floor((effectiveEndAt.getTime() - session.startWorkAt.getTime()) / 60000);
        totalWorkMinutes = Math.max(0, elapsed - totalBreakMinutes);
      }

      // Preserve-if-present: a session closed by a different (possibly
      // racing) path already recorded its own valid status/reason — don't
      // let a reconciliation pass overwrite facts about *how* it closed,
      // only fix what's structurally missing (e.g. path D's historical
      // null closureReason).
      const resolvedStatus = wasAlreadyTerminal ? session.status : options.terminalStatus;
      const resolvedClosureReason = session.closureReason ?? options.closureReason;

      const updateData: {
        status: string;
        logoutAt: Date;
        closureReason: string;
        totalWorkMinutes: number;
        totalBreakMinutes: number;
        autoClosed?: boolean;
        autoClosedAt?: Date;
      } = {
        status: resolvedStatus,
        logoutAt: effectiveEndAt,
        closureReason: resolvedClosureReason,
        totalWorkMinutes,
        totalBreakMinutes,
      };
      if (resolvedStatus === 'AUTO_CLOSED' && !session.autoClosed) {
        updateData.autoClosed = true;
        updateData.autoClosedAt = options.autoClosedAt ?? effectiveEndAt;
      }

      const updated = await this.attendanceAuthority.updateWorkSession(sessionId, updateData, tx);

      await this.ticketLedger.pauseActiveLogsForUser(
        {
          userId: session.userId,
          pauseReason: options.ticketPauseReason,
          endedAt: effectiveEndAt,
          workSessionId: session.id,
        },
        tx,
      );

      return {
        session: updated,
        totalWorkMinutes,
        totalBreakMinutes,
        didClose: !wasAlreadyTerminal,
        userId: session.userId,
      };
    }
  }

  /**
   * Flips the user's presence to LOGGED_OUT after a closure has committed.
   *
   * Goes through AttendanceAuthorityService because that is the single writer
   * for user status in this codebase -- a direct user.update here would be the
   * kind of parallel write that produces drift between the dashboard and the
   * lists. endWork() performs exactly this call at exactly this point.
   */
  async markUserLoggedOut(userId: string, tx?: Prisma.TransactionClient) {
    await this.attendanceAuthority.setUserStatus(userId, 'LOGGED_OUT', undefined, tx);
  }

  /**
   * Post-commit audit for a closure. Emitted only when this call actually
   * closed the session, so a reconciliation pass never double-audits.
   */
  async afterWorkSessionFinalized(txResult: any, options: FinalizeWorkSessionOptions) {
    if (txResult.didClose) {
      await this.prisma.attendanceEvent.create({
        data: {
          userId: options.actorUserId ?? txResult.userId,
          workSessionId: txResult.session.id,
          eventType: options.attendanceEventType,
          source: options.eventSource,
          metadata: options.eventMetadata,
        },
      }).catch(() => {});

      this.eventLogger.log({
        actorId: options.actorUserId ?? txResult.userId,
        entityType: 'WorkdaySession',
        entityId: txResult.session.id,
        action: OperationalAction.WORKDAY_ENDED,
        metadata: { closureReason: txResult.session.closureReason, source: options.eventSource },
      }).catch(() => {});

      // Only a completed employee punch-out/end-day can earn comp off. System
      // auto-closes are deliberately excluded because they are not completed
      // punch pairs and may overstate the hours actually worked.
      if (options.eventSource === 'manual' && this.compOff) {
        const businessDate = txResult.session.date instanceof Date
          ? txResult.session.date.toISOString().slice(0, 10)
          : String(txResult.session.date).slice(0, 10);
        await this.compOff.evaluateCompletedWorkday(
          txResult.userId,
          businessDate,
          txResult.session.id,
        ).catch((error) => this.logger.warn(`Comp-off evaluation failed for ${txResult.userId}: ${error?.message ?? error}`));
      }
    }

    return {
      session: txResult.session,
      totalWorkMinutes: txResult.totalWorkMinutes,
      totalBreakMinutes: txResult.totalBreakMinutes,
    };
  }

  // Single shared closer, public surface unchanged. Callers that own their own
  // transaction use finalizeWorkSessionInTransaction + afterWorkSessionFinalized
  // instead; everything else keeps calling this and behaves exactly as before.
  async finalizeWorkSession(sessionId: string, options: FinalizeWorkSessionOptions) {
    const txResult = await this.prisma.$transaction((tx) =>
      this.finalizeWorkSessionInTransaction(tx, sessionId, options),
    );
    return this.afterWorkSessionFinalized(txResult, options);
  }

  /**
   * Closes a session and sets its user's presence in ONE transaction: the
   * break closure and totals, the terminal session fields, the employee-timer
   * pause and the user status (LOGGED_OUT for End Day and the scheduler's
   * auto-close / auto-stop, OFFLINE for idle auto-logout) commit together or
   * not at all. The closure audit runs only after the commit.
   *
   * `didClose` is false when the session was already terminal (an idempotent
   * reconciliation pass); callers send their "auto-closed" notification only
   * when it is true, so a retry never notifies twice.
   */
  async finalizeWorkSessionWithPresence(
    sessionId: string,
    options: FinalizeWorkSessionOptions,
    userStatus: 'LOGGED_OUT' | 'OFFLINE',
  ) {
    const txResult = await this.prisma.$transaction(async (tx) => {
      const closed = await this.finalizeWorkSessionInTransaction(tx, sessionId, options);
      await this.attendanceAuthority.setUserStatus(closed.userId, userStatus, undefined, tx);
      return closed;
    }, WORKDAY_TIMER_TRANSACTION);
    const result = await this.afterWorkSessionFinalized(txResult, options);
    return { ...result, didClose: txResult.didClose, userId: txResult.userId };
  }

  /** Marks the person as having left their running meetings; a meeting with nobody left in it is completed. */
  private async leaveMeetingsOnEndDay(userId: string, meetingIds: string[], now: Date) {
    for (const meetingId of meetingIds) {
      await this.prisma.meetingParticipant.updateMany({ where: { meetingId, userId }, data: { status: 'LEFT', leftAt: now } });
      const stillIn = await this.prisma.breakLog.count({ where: { meetingId, breakType: 'MEETING', endAt: null } });
      if (stillIn === 0) {
        const completed = await this.prisma.meeting.updateMany({ where: { id: meetingId, status: 'IN_PROGRESS' }, data: { status: 'COMPLETED', endedAt: now } });
        await this.prisma.meetingParticipant.updateMany({ where: { meetingId, status: 'INVITED' }, data: { status: 'REJECTED', respondedAt: now } });
        if (completed.count > 0) {
          await createPlannedMeetingTicket(this.prisma, meetingId);
          const meeting = await this.prisma.meeting.findUnique({
            where: { id: meetingId },
            select: { topic: true, organizerNameSnapshot: true, approverIds: true, approvalStatus: true },
          });
          if (meeting?.approvalStatus === 'PENDING') {
            await Promise.all(meeting.approverIds.map((approverId) => this.notificationEventService.sendNotification(
              approverId,
              'reviewPending',
              {
                title: 'Meeting waiting for your approval',
                message: `${meeting.organizerNameSnapshot}'s meeting "${meeting.topic}" has ended. Approve or reject it in Apex.`,
                type: NotificationType.INFO,
                link: meetingApprovalLink(meetingId),
                entityId: meetingId,
                entityType: 'Meeting',
                dedupeKey: `meeting-approval:${meetingId}:${approverId}`,
              },
            ).catch(() => undefined)));
          }
        }
      }
    }
  }

  async startBreak(userId: string, dto: { breakType: string; estimatedMinutes?: number; note?: string }) {
    const today = this.getTodayDate();
    const now = this.tva.now();
    const estimatedMinutes = dto.estimatedMinutes === undefined || dto.estimatedMinutes === null
      ? null
      : Number(dto.estimatedMinutes);
    if (estimatedMinutes !== null && (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 1440)) {
      throw new BadRequestException('Planned break duration must be a whole number from 1 to 1440 minutes');
    }
    // "Other": what the break is for, in the person's own words.
    const note = dto.breakType === 'OTHER' && typeof dto.note === 'string' ? dto.note.trim().slice(0, 120) || null : null;
    // A manual break without an estimate uses the agreed 60-minute fallback.
    // Meetings are represented as breaks internally but are not break alarms.
    // A call (owner, 8 Dec 2026) is a break type that only records its start and end time:
    // no planned end, so no break alarm, like a meeting.
    const plannedEndAt = dto.breakType === 'MEETING' || dto.breakType === 'CALL'
      ? null
      : new Date(now.getTime() + (estimatedMinutes ?? 60) * 60_000);

    const session = await this.prisma.workSession.findFirst({
      where: { userId, date: today },
      orderBy: { createdAt: 'desc' },
      include: {
        breakLogs: {
          where: { endAt: null },
          orderBy: { startAt: 'asc' },
        },
      },
    });
    // Workflow-state problems are the caller's (4xx), not server failures (500).
    const openBreaks = session?.breakLogs ?? [];
    if (session && this.isOpenSession(session) && (session.status === 'ON_BREAK' || openBreaks.length > 0)) {
      throw new ConflictException('User is already on a break.');
    }
    // A break can start while WORKING, or while IDLE (from the idle prompt).
    // Idle has already paused the person's clocks, so the break pauses nothing
    // more; it is marked so that ending it resumes the idle-paused ticket.
    if (!session || !this.isOpenSession(session) || !['WORKING', 'IDLE'].includes(session.status)) {
      throw new BadRequestException('No active working session');
    }
    const fromIdle = session.status === 'IDLE';

    // The break record, ON_BREAK session and user status, the BREAK_START
    // event and the ticket-timer pause commit together: a failed pause can
    // never leave someone ON_BREAK with a productive timer still running.
    const breakLog = await this.prisma.$transaction(async (tx) => {
      await this.lockSessionStillIn(tx, session.id, fromIdle ? 'IDLE' : 'WORKING', 'User is already on a break.');

      const created = await tx.breakLog.create({
        data: {
          userId,
          workSessionId: session.id,
          breakType: dto.breakType,
          estimatedMinutes,
          plannedEndAt,
          startAt: now,
          reason: dto.breakType,
          note,
          source: dto.breakType === 'MEETING'
            ? 'MEETING_UNCLASSIFIED'
            : dto.breakType === 'CALL'
            ? 'CALL'
            : (fromIdle ? BREAK_FROM_IDLE_SOURCE : 'MANUAL_BREAK'),
        },
      });

      await this.attendanceAuthority.updateWorkSession(session.id, { status: 'ON_BREAK' }, tx);

      await tx.attendanceEvent.create({
        data: {
          userId,
          workSessionId: session.id,
          eventType: 'BREAK_START',
          metadata: { breakType: dto.breakType },
        },
      });

      await this.attendanceAuthority.setUserStatus(userId, 'ON_BREAK', undefined, tx);

      await this.ticketLedger.pauseActiveLogsForUser({
        userId,
        pauseReason: 'BREAK',
        breakLogId: created.id,
        endedAt: now,
      }, tx);

      return created;
    }, WORKDAY_TIMER_TRANSACTION);

    this.eventLogger.log({
      actorId: userId,
      entityType: 'WorkdaySession',
      entityId: session.id,
      action: OperationalAction.BREAK_STARTED,
      metadata: { breakType: dto.breakType, estimatedMinutes, plannedEndAt },
    }).catch(() => {});

    return { breakLog };
  }

  async endBreak(
    userId: string,
    input: BreakEndOrigin | BreakEndContext = 'USER_RESUME',
  ) {
    const context: BreakEndContext = typeof input === 'string' ? { origin: input } : input;
    const origin = context.origin ?? 'USER_RESUME';
    const today = this.getTodayDate();
    const now = this.tva.now();

    const session = await this.prisma.workSession.findFirst({
      where: { userId, date: today },
      orderBy: { createdAt: 'desc' },
      include: {
        breakLogs: {
          where: { endAt: null },
          orderBy: { startAt: 'asc' },
        },
      },
    });
    // Ending a break that is not open is a workflow-state conflict (4xx).
    const openBreaks = session?.breakLogs ?? [];
    if (!session || !this.isOpenSession(session) || session.status !== 'ON_BREAK' || openBreaks.length === 0) {
      throw new ConflictException('No active break found.');
    }
    // Two open breaks at once is corrupt data, not a caller mistake: stays a 500.
    if (openBreaks.length > 1) throw new Error('Multiple open breaks found');
    const openBreak = openBreaks[0];
    const durationMinutes = Math.max(0, Math.floor(
      (now.getTime() - openBreak.startAt.getTime()) / 60000,
    ));

    // The break close, WORKING session and user status, the BREAK_END event
    // and the ticket resume commit together. A resume failure rolls the whole
    // break end back, so the person is still ON_BREAK and can simply retry —
    // never WORKING with the ticket this break paused left stranded.
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockSessionStillIn(tx, session.id, 'ON_BREAK', 'No active break found.');

      const closed = await tx.breakLog.update({
        where: { id: openBreak.id },
        // Closing the break also retires its alarm, so no device rings later.
        data: { endAt: now, durationMinutes, warningStage: 'COMPLETE', warningUpdatedAt: now },
      });

      await this.attendanceAuthority.updateWorkSession(session.id, {
        status: 'WORKING',
        totalBreakMinutes: (session.totalBreakMinutes ?? 0) + (openBreak.breakType !== 'MEETING' ? durationMinutes : 0),
      }, tx);

      await tx.attendanceEvent.create({
        data: {
          userId,
          workSessionId: session.id,
          eventType: 'BREAK_END',
          source: origin === 'MEETING_CANCEL' ? 'system' : 'manual',
          metadata: { origin, breakLogId: openBreak.id, breakType: openBreak.breakType },
          ipAddress: context.ipAddress,
          deviceMetadata: context.userAgent ? { userAgent: context.userAgent } : undefined,
        },
      });

      await this.attendanceAuthority.setUserStatus(userId, 'WORKING', now, tx);

      // A break taken from idle paused nothing itself (idle had already): the
      // employee ticket comes back through the workday resume, which resumes
      // the idle-paused ticket and never a review.
      if (openBreak.source === BREAK_FROM_IDLE_SOURCE) {
        await this.ticketLedger.resumeAfterWorkdayStart(userId, tx);
      } else {
        await this.ticketLedger.resumeLogsForBreak(openBreak.id, userId, tx);
      }

      return closed;
    }, WORKDAY_TIMER_TRANSACTION);

    this.eventLogger.log({
      actorId: userId,
      entityType: 'WorkdaySession',
      entityId: session.id,
      action: OperationalAction.BREAK_ENDED,
      metadata: { durationMinutes, origin, breakLogId: openBreak.id, breakType: openBreak.breakType },
      ip: context.ipAddress,
      device: context.userAgent,
      actorContext: context.actorContext ?? origin,
    }).catch(() => {});

    this.notificationEventService.emitBreakWarningChanged?.(userId, openBreak.id);

    return { breakLog: updated, durationMinutes };
  }

  async getActiveBreakWarning(userId: string) {
    const warning = await this.prisma.breakLog.findFirst({
      where: { userId, endAt: null, warningStage: { in: ['EARLY_ACTIVE', 'FINAL_ACTIVE'] } },
      orderBy: { startAt: 'desc' },
      select: {
        id: true,
        breakType: true,
        estimatedMinutes: true,
        plannedEndAt: true,
        startAt: true,
        warningStage: true,
        warningUpdatedAt: true,
      },
    });
    if (!warning) return { warning: null };
    return {
      warning: {
        breakLogId: warning.id,
        breakType: warning.breakType,
        estimatedMinutes: warning.estimatedMinutes,
        plannedEndAt: warning.plannedEndAt,
        startedAt: warning.startAt,
        phase: warning.warningStage === 'EARLY_ACTIVE' ? 'EARLY' : 'FINAL',
        triggeredAt: warning.warningUpdatedAt,
      },
    };
  }

  async handleBreakWarning(
    userId: string,
    dto: { breakLogId: string; phase: 'EARLY' | 'FINAL'; action: 'LATER' },
  ) {
    if (!dto?.breakLogId || !['EARLY', 'FINAL'].includes(dto.phase) || dto.action !== 'LATER') {
      throw new BadRequestException('A valid break warning action is required');
    }
    const expectedStage = dto.phase === 'EARLY' ? 'EARLY_ACTIVE' : 'FINAL_ACTIVE';
    const nextStage = dto.phase === 'EARLY' ? 'FINAL_PENDING' : 'COMPLETE';
    // Conditional update: a second device pressing Later, or a break that
    // ended meanwhile, changes nothing and is reported as no longer active.
    const { count } = await this.prisma.breakLog.updateMany({
      where: { id: dto.breakLogId, userId, endAt: null, warningStage: expectedStage },
      data: { warningStage: nextStage, warningUpdatedAt: this.tva.now() },
    });
    if (!count) throw new ConflictException('This break warning is no longer active');
    this.notificationEventService.emitBreakWarningChanged?.(userId, dto.breakLogId);
    return { ok: true, warningStage: nextStage };
  }

  async reportIdle(userId: string, idleDuration: number) {
    // Whole minutes of inactivity measured by the client, at most one day.
    const minutes = typeof idleDuration === 'number' ? idleDuration : Number(idleDuration);
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 24 * 60) {
      throw new BadRequestException('idleDuration must be a number of minutes between 0 and 1440.');
    }
    const today = this.getTodayDate();
    const now = this.tva.now();

    // The IDLE session and user status, the back-dated ticket pause and the
    // IDLE_DETECTED event commit together: idle is never ticket work.
    // Only a WORKING session goes IDLE. A report that arrives after the person
    // has moved on (a break, End Day, another tab already reported) changes no
    // state: it is recorded as not applied, and never overwrites the newer one.
    let applied = false;
    await this.prisma.$transaction(async (tx) => {
      if (minutes >= 20) {
        const wentIdle = await this.attendanceAuthority.updateManyWorkSessions(
          { userId, date: today, status: 'WORKING' },
          { status: 'IDLE' },
          tx,
        );
        applied = (wentIdle?.count ?? 0) > 0;

        if (applied) {
          await this.attendanceAuthority.setUserStatus(userId, 'IDLE', undefined, tx);
          // Pause this person's own clocks (employee work and any review),
          // back-dated to when the idle period began. Resuming work picks the
          // employee ticket back up; a review never resumes by itself.
          await this.ticketLedger.pauseActiveLogsForUser({
            userId,
            pauseReason: LEDGER_PAUSE_REASONS.IDLE,
            endedAt: new Date(now.getTime() - minutes * 60_000),
          }, tx);
        }
      }

      await tx.attendanceEvent.create({
        data: {
          userId,
          eventType: 'IDLE_DETECTED',
          source: 'system',
          metadata: { idleDuration: minutes, applied },
        },
      });
    }, WORKDAY_TIMER_TRANSACTION);

    return { status: 'ok', applied };
  }

  async resumeWork(userId: string, breakEndContext: BreakEndContext = {}) {
    const today = this.getTodayDate();
    const now = this.tva.now();

    // From a break, "resume" is a break end: close the break and resume the
    // ticket it paused, exactly like the break banner's Resume Work button.
    // Flipping the session to WORKING here would leave the break open and the
    // ticket clock paused while the person is working.
    const current = await this.prisma.workSession.findFirst({
      where: { userId, date: today },
      orderBy: { createdAt: 'desc' },
    });
    if (current?.status === 'ON_BREAK') {
      await this.endBreak(userId, { ...breakEndContext, origin: 'USER_RESUME' });
      return { message: 'Resumed', updated: 1 };
    }

    // WORKING again and the ticket the person's day paused resumed, together.
    // Counting restarts now; the idle stretch stays out.
    const session = await this.prisma.$transaction(async (tx) => {
      const resumed = await this.attendanceAuthority.updateManyWorkSessions(
        { userId, date: today, status: { in: ['IDLE', 'ON_BREAK', 'LOGGED_IN'] } },
        { status: 'WORKING' },
        tx,
      );

      // Nothing to resume (already WORKING, or the day was ended or closed
      // elsewhere): write nothing. A stale tab's Resume must never mark an
      // ended day as WORKING.
      if (resumed.count === 0) return resumed;

      await tx.attendanceEvent.create({
        data: { userId, eventType: 'RESUME_WORK', source: 'manual' },
      });

      await this.attendanceAuthority.setUserStatus(userId, 'WORKING', now, tx);

      await this.ticketLedger.resumeAfterWorkdayStart(userId, tx);
      return resumed;
    }, WORKDAY_TIMER_TRANSACTION);

    return { message: 'Resumed', updated: session.count };
  }

  /**
   * Row-locks a work session inside a workday transaction and re-checks it is
   * still in the state the caller validated before opening it, so two
   * concurrent break starts / ends cannot both pass the check.
   */
  private async lockSessionStillIn(
    tx: Prisma.TransactionClient,
    sessionId: string,
    expectedStatus: string,
    conflictMessage: string,
  ) {
    await tx.$queryRaw`SELECT id FROM "work_sessions" WHERE id = ${sessionId} FOR UPDATE`;
    const locked = await tx.workSession.findUnique({ where: { id: sessionId }, select: { status: true, logoutAt: true } });
    if (!locked || locked.logoutAt || locked.status !== expectedStatus) {
      throw new ConflictException(conflictMessage);
    }
  }

  async resumeAutoClosedWork(userId: string) {
    const today = this.getTodayDate();
    const now = this.tva.now();

    const oldSession = await this.prisma.workSession.findFirst({
      where: { userId, date: today, autoClosed: true },
      orderBy: { createdAt: 'desc' },
    });

    if (!oldSession) {
      throw new Error('No auto-closed session found for today');
    }

    // The continuation session, START_WORK event, WORKING status and the
    // ticket resume commit together.
    const newSession = await this.prisma.$transaction(async (tx) => {
      const created = await this.attendanceAuthority.createWorkSession({
        userId,
        date: today,
        loginAt: now,
        startWorkAt: now,
        status: 'WORKING',
        continuationOfSessionId: oldSession.id,
      }, tx);

      await tx.attendanceEvent.create({
        data: {
          userId,
          workSessionId: created.id,
          eventType: 'START_WORK',
          source: 'USER_RESUMED_AFTER_AUTO_CLOSE',
        },
      });

      await this.attendanceAuthority.setUserStatus(userId, 'WORKING', now, tx);

      await this.ticketLedger.resumeAfterWorkdayStart(userId, tx);
      return created;
    }, WORKDAY_TIMER_TRANSACTION);

    this.eventLogger.log({
      actorId: userId,
      entityType: 'WorkdaySession',
      entityId: newSession.id,
      action: OperationalAction.WORKDAY_STARTED,
    }).catch(() => {});

    return { session: newSession, message: 'Workday resumed after auto-close' };
  }

  // Called when the user picks "Continue Working" on the auto-close consent
  // prompt. Does not touch session status (a user on a break stays on break) —
  // it only refreshes the activity signal shouldPolicyAutoStop checks, so the
  // backend's own grace-period safety net doesn't treat them as abandoned, and
  // records a distinct, clearly-labeled event for the audit trail.
  async continueWorking(userId: string) {
    const today = this.getTodayDate();
    const now = this.tva.now();

    const session = await this.prisma.workSession.findFirst({
      where: { userId, date: today },
      orderBy: { createdAt: 'desc' },
    });

    if (!session || !['WORKING', 'ON_BREAK'].includes(session.status)) {
      throw new Error('No active session to continue');
    }

    await this.attendanceAuthority.setUserStatus(userId, session.status, now);

    await this.prisma.attendanceEvent.create({
      data: {
        userId,
        workSessionId: session.id,
        eventType: 'WORKDAY_CONTINUED',
        source: 'manual',
      },
    });

    this.eventLogger.log({
      actorId: userId,
      entityType: 'WorkdaySession',
      entityId: session.id,
      action: OperationalAction.WORKDAY_CONTINUED,
    }).catch(() => {});

    return { message: 'Continuing workday' };
  }

  async getToday(userId: string) {
    const today = this.getTodayDate();
    const now = this.tva.now();

    // Fetch all sessions for today to aggregate
    const sessions = await this.prisma.workSession.findMany({
      where: { userId, date: today },
      orderBy: { createdAt: 'asc' },
      include: {
        breakLogs: { orderBy: { startAt: 'asc' } },
        attendanceEvents: { orderBy: { timestamp: 'asc' } },
      },
    });

    const session = sessions.length > 0 ? sessions[sessions.length - 1] : null;

    const onLeave = await this.prisma.leaveRequest.findFirst({
      where: {
        userId,
        status: 'APPROVED',
        startDate: { lte: today },
        endDate: { gte: today },
      },
    });

    const sessionsForRuntime = sessions.map((s) => ({
      ...s,
      breakLogs: s.breakLogs.filter((b: any) => b.breakType !== 'MEETING'),
    }));
    const rt = calculateWorkdayRuntime(sessionsForRuntime as any, now);
    // A cancelled meeting is recorded as plain working time, never as meeting time.
    const countedMeeting = (breakLog: any) => breakLog.breakType === 'MEETING' && breakLog.source !== 'MEETING_CANCELLED';
    const meetingMinutes = sessions.reduce((total, currentSession) => total + currentSession.breakLogs
      .filter(countedMeeting)
      .reduce((sessionTotal: number, breakLog: any) => {
        const endAt = breakLog.endAt ?? now;
        return sessionTotal + Math.max(0, breakLog.durationMinutes ?? Math.floor((endAt.getTime() - breakLog.startAt.getTime()) / 60000));
      }, 0), 0);
    const meetingCount = sessions.reduce((total, currentSession) => total + currentSession.breakLogs
      .filter(countedMeeting).length, 0);

    const remainingBreakMinutes = Math.max(0, DAILY_BREAK_ALLOWANCE_MINUTES - rt.totalBreakMinutes);
    const exceededBreakMinutes = Math.max(0, rt.totalBreakMinutes - DAILY_BREAK_ALLOWANCE_MINUTES);

    // Tells the frontend when to show the auto-close consent prompt. A manual
    // break is exempt from current-day policy auto-stop, so it must not show a
    // misleading prompt; once the person resumes WORKING, normal cutoff rules
    // apply again.
    let needsAutoCloseConsent = false;
    let autoCloseTime: string | null = null;
    // Auto-close is frozen while the person is in a meeting: no prompt until it ends.
    const inMeeting = Boolean(session?.breakLogs?.some((b: any) => !b.endAt && b.breakType === 'MEETING'));
    if (session?.status === 'WORKING' && !inMeeting) {
      const policySetting = await this.prisma.appSetting.findUnique({ where: { key: 'workday_policy' } });
      const policy = (policySetting?.value as any) ?? null;
      // Due at the same instant the scheduler would stop the day.
      const consent = autoCloseConsentDue(now, policy, this.tva.companyTimezone());
      needsAutoCloseConsent = consent.due;
      autoCloseTime = consent.autoCloseTime;
    }

    return {
      session,
      allSessions: sessions,
      elapsedWorkMinutes: rt.elapsedWorkMinutes,
      focusedWorkMinutes: Math.max(0, rt.elapsedWorkMinutes - meetingMinutes),
      meetingMinutes,
      meetingCount,
      totalBreakMinutes: rt.totalBreakMinutes,
      firstStartTime: rt.firstStartTime,
      currentEndTime: rt.currentEndTime,
      autoClosedCount: rt.autoClosedCount,
      isResumed: rt.isResumed,
      sessionCount: rt.sessionCount,
      onLeaveToday: !!onLeave,
      leaveInfo: onLeave,
      allowedBreakMinutes: DAILY_BREAK_ALLOWANCE_MINUTES,
      usedBreakMinutes: rt.totalBreakMinutes,
      remainingBreakMinutes,
      exceededBreakMinutes,
      needsAutoCloseConsent,
      autoCloseTime,
      // Same rule POST /tickets enforces (ActiveWorkdayPolicyService): the
      // latest session of the company day decides.
      ticketCreation: ticketCreationState(isPunchedInSession(session)),
    };
  }

  async getTeam(requestingUser: any, requestedDate?: string) {
    const today = this.getTodayDate();
    const todayString = today.toISOString().slice(0, 10);
    let selectedDate = today;
    let selectedDateString = todayString;

    if (requestedDate) {
      const parsed = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
        ? new Date(`${requestedDate}T00:00:00.000Z`)
        : null;
      if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== requestedDate) {
        throw new BadRequestException('date must be a real calendar date in YYYY-MM-DD form');
      }
      if (requestedDate > todayString) {
        throw new BadRequestException('Team attendance cannot be requested for a future date');
      }
      selectedDate = parsed;
      selectedDateString = requestedDate;
    }

    const isToday = selectedDateString === todayString;
    const roleNameRaw = requestingUser.role?.name ?? requestingUser.role ?? '';
    const roleName = typeof roleNameRaw === 'string' ? roleNameRaw : '';
    const isHR = (requestingUser as any).isHR;
    const isAdminLevel = ['SUPER_ADMIN', 'ADMIN'].includes(roleName);

    let userFilter: any = { isActive: true, isSystemAccount: false, id: { not: requestingUser.id } };

    if (this.hierarchyScope) {
      const scope = await this.hierarchyScope.visibleUserIds(requestingUser);
      if (!scope.userIds.length) return [];
      userFilter.id = { in: scope.userIds };
    }

    if (!this.hierarchyScope && !isHR && !isAdminLevel) {
      if (['EMPLOYEE', 'INTERN'].includes(roleName)) {
        return [];
      }
      if (roleName === 'TEAM_LEAD') {
        // A team lead sees explicit active-team members, not every employee in
        // the same department. This is the same hierarchy boundary used by
        // team insights and is independent of whether the lead has punched in.
        const teams = await this.prisma.team.findMany({
          where: { teamLeadId: requestingUser.id, isActive: true },
          select: { members: { select: { userId: true } } },
        });
        const memberIds = [...new Set(teams.flatMap((team) => team.members.map((member) => member.userId)))]
          .filter((id) => id !== requestingUser.id);
        if (!memberIds.length) return [];
        userFilter.id = { in: memberIds };
      } else {
        const access = await this.prisma.managerDeptAccess.findMany({
          where: { managerId: requestingUser.id },
        });
        // Managers use explicit department assignments; their profile
        // department is only a fallback for legacy manager records.
        const deptIds = access.map((a) => a.departmentId);
        if (roleName === 'MANAGER' && deptIds.length === 0 && requestingUser.departmentId) deptIds.push(requestingUser.departmentId);
        if (deptIds.length === 0) return [];
        userFilter.departmentId = { in: [...new Set(deptIds)] };
      }
    }

    const viewDept = viewDepartmentOf(requestingUser);
    // Top-bar department: its members and the managers who head it (the viewer
    // is added by the page itself).
    if (viewDept) userFilter.AND = [...(userFilter.AND ?? []), viewDepartmentPeopleWhere(viewDept)];

    // This endpoint represents the Team Lead's department plus people below
    // the viewer through teams and reporting lines. It never includes seniors.
    if (roleName === 'TEAM_LEAD') {
      // A department head can have downstream Team Leads in nested
      // departments, so retain those leads alongside employees and interns.
      userFilter.role = { name: { in: ['TEAM_LEAD', 'EMPLOYEE', 'INTERN'] } };
    } else if (roleName === 'MANAGER') {
      userFilter.role = { name: { in: ['TEAM_LEAD', 'EMPLOYEE', 'INTERN'] } };
    } else if (isAdminLevel || isHR) {
      userFilter.role = { name: { in: ['MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'INTERN'] } };
    }

    const globalPolicySetting = await this.prisma.appSetting.findUnique({ where: { key: 'workday_policy' } });
    const globalPolicy = (globalPolicySetting?.value as any) ?? {
      timezone: DEFAULT_COMPANY_TIMEZONE,
      employee: { startTime: '09:30', endTime: '18:30', flexible: false },
      teamLead: { entryWindowStart: '09:30', entryWindowEnd: '10:30', flexible: false },
    };

    const members = await this.prisma.user.findMany({
      where: userFilter,
      include: {
        role: true,
        department: true,
        workSessions: {
          where: { date: selectedDate },
          orderBy: { createdAt: 'asc' },
          include: { breakLogs: true },
        },
        leaveRequests: {
          where: {
            status: 'APPROVED',
            startDate: { lte: selectedDate },
            endDate: { gte: selectedDate },
          },
        },
        workdayPolicyOverride: true,
      },
      orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
    });

    const calculationTime = isToday
      ? this.tva.now()
      : this.tva.companyInstantAt(selectedDateString, '23:59') ?? new Date(`${selectedDateString}T23:59:59.999Z`);
    return members.map((m) => {
      // Latest session of the day, not the first — a user can have multiple
      // sessions per day, and the most recent one is what reflects current status.
      const session = m.workSessions.length > 0 ? m.workSessions[m.workSessions.length - 1] : null;
      const leave = m.leaveRequests[0] ?? null;
      
      const workSessionsForRuntime = m.workSessions.map((s: any) => ({
        ...s,
        breakLogs: s.breakLogs.filter((b: any) => b.breakType !== 'MEETING'),
      }));
      const rt = calculateWorkdayRuntime(workSessionsForRuntime as any, calculationTime);
      const firstStartTime = rt.firstStartTime;
      const totalWorkMins = rt.elapsedWorkMinutes;
      const totalBreakMins = rt.totalBreakMinutes;

      let isLate = false;
      let policySource = 'ROLE_POLICY';
      const userRole = m.role?.name?.toLowerCase() ?? '';
      
      let tz = globalPolicy.timezone ?? DEFAULT_COMPANY_TIMEZONE;
      let expectedStart = globalPolicy.employee?.startTime ?? '09:30';
      let isFlexible = false;

      if (m.workdayPolicyOverride) {
        policySource = 'USER_OVERRIDE';
        tz = m.workdayPolicyOverride.timezone ?? tz;
        expectedStart = m.workdayPolicyOverride.startTime ?? expectedStart;
        isFlexible = m.workdayPolicyOverride.flexible;
      } else if (userRole === 'team_lead') {
        expectedStart = globalPolicy.teamLead?.entryWindowEnd ?? '10:30';
        isFlexible = globalPolicy.teamLead?.flexible ?? false;
      } else if (['manager', 'admin', 'super_admin'].includes(userRole)) {
        isFlexible = true;
      }

      if (firstStartTime && !isFlexible) {
        isLate = TimezoneUtil.isLate(firstStartTime, expectedStart, tz);
      }

      const breakCount = workSessionsForRuntime.reduce((sum, s: any) => sum + s.breakLogs.length, 0);
      const exceededBreakMinutes = Math.max(0, totalBreakMins - DAILY_BREAK_ALLOWANCE_MINUTES);
      const lastCompletedSession = [...m.workSessions].reverse().find((item) => item.logoutAt);

      return {
        id: m.id,
        name: m.name,
        avatar: m.avatar,
        photoUrl: (m as any).photoUrl,
        role: m.role,
        department: m.department,
        workStatus: m.currentStatus,
        todaySession: session,
        // Authoritative workday end timestamp — sourced directly from the
        // WorkSession record (set by endWork() and the auto-close scheduler).
        // The frontend MUST display this; it must never compute End Time itself.
        startTime: rt.firstStartTime,
        endTime: lastCompletedSession?.logoutAt ?? null,
        hasOpenSession: isToday && !!session && !session.logoutAt,
        onLeaveToday: !!leave,
        leaveType: leave?.type ?? null,
        workMinutesToday: totalWorkMins,
        breakMinutesToday: totalBreakMins,
        breakMinutes: totalBreakMins,
        breakCount,
        allowedBreakMinutes: DAILY_BREAK_ALLOWANCE_MINUTES,
        exceededBreakMinutes,
        lastActiveAt: m.lastActiveAt,
        isLate,
        isFlexible,
        policySource,
        autoClosed: session?.autoClosed ?? false,
        selectedDate: selectedDateString,
        isToday,
      };
    });
  }
}

