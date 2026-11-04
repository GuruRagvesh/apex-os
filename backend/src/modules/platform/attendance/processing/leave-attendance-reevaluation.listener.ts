import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';
import { LeaveStatus } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { COMPANY_CRON_TIMEZONE } from '../../../../common/constants/company-time.constants';
import { EventLoggerService, OperationalAction } from '../../../../common/services/event-logger.service';
import { DailyAttendanceEvaluatorService } from '../evaluation/daily-attendance-evaluator.service';
import { describeSettlement, businessMonthOf } from '../evaluation/attendance-settlement';
import { AttendanceProcessingService } from './attendance-processing.service';
import {
  LEAVE_ATTENDANCE_AFFECTED,
  type LeaveAttendanceAffectedEvent,
} from '../../../operations/leave/leave-settlement.service';

/** How far back the daily sweep looks for approvals whose event may have been lost. */
const SWEEP_LOOKBACK_DAYS = 7;

export interface LeaveReevaluationResult {
  written: string[];
  unchanged: string[];
  /** Settled days (finalized, locked, corrected, payroll-closed): left for HR. */
  settled: Array<{ businessDate: string; reasons: string[] }>;
  failed: string[];
}

/**
 * Re-evaluates attendance after a leave is final-approved.
 *
 * Without this, a leave approved after its days were evaluated stayed
 * ABSENT / LWP / MISSING_PUNCH, because the scheduled passes only revisit
 * today and yesterday. Only past days up to today are touched; future days
 * are evaluated by the ordinary passes when they come.
 *
 * Follows the processing-mode gate (OFFICIAL only), and never changes a
 * settled day (TP11): finalized, locked, manually corrected or in a
 * finalized/sent payroll month. Those are recorded for HR instead.
 *
 * The event is in-process, so a restart between commit and listener loses it.
 * The daily sweep re-runs the same idempotent pass for recent approvals:
 * unchanged days stay UNCHANGED, so repeats write nothing.
 */
@Injectable()
export class LeaveAttendanceReevaluationListener {
  private readonly logger = new Logger(LeaveAttendanceReevaluationListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly eventLogger: EventLoggerService,
    private readonly evaluator: DailyAttendanceEvaluatorService,
    private readonly processing: AttendanceProcessingService,
  ) {}

  @OnEvent(LEAVE_ATTENDANCE_AFFECTED, { async: true })
  async onLeaveAffected(event: LeaveAttendanceAffectedEvent) {
    // A listener failure must never surface as a failed leave approval.
    try {
      await this.reevaluate(event);
    } catch (error: any) {
      this.logger.warn(`Leave re-evaluation failed for leave ${event.leaveId}: ${error?.message ?? error}`);
    }
  }

  /**
   * Safety net for lost events. After the 00:30 post-day pass and before the
   * 01:00 LWP job and 02:00 finalize, so a missed correction lands before the
   * day can be finalized.
   */
  @Cron('45 0 * * *', { name: 'attendance-leave-reevaluation-sweep', timeZone: COMPANY_CRON_TIMEZONE })
  async sweepRecentApprovals() {
    const state = await this.processing.mode();
    if (state.mode !== 'OFFICIAL') return { leaves: 0, written: 0 };
    const since = new Date(this.tva.now().getTime() - SWEEP_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const leaves = await this.prisma.leaveRequest.findMany({
      where: { status: LeaveStatus.APPROVED, approvalStage: 'COMPLETE', updatedAt: { gte: since } },
      select: { id: true, userId: true, startDate: true, endDate: true },
    });
    let written = 0;
    for (const leave of leaves) {
      try {
        const out = await this.reevaluate(
          { leaveId: leave.id, userId: leave.userId, startDate: leave.startDate, endDate: leave.endDate },
          'sweep',
        );
        written += out?.written.length ?? 0;
      } catch (error: any) {
        this.logger.warn(`Leave re-evaluation sweep failed for leave ${leave.id}: ${error?.message ?? error}`);
      }
    }
    return { leaves: leaves.length, written };
  }

  async reevaluate(
    event: LeaveAttendanceAffectedEvent,
    source: 'event' | 'sweep' = 'event',
  ): Promise<LeaveReevaluationResult | null> {
    const state = await this.processing.mode();
    if (state.mode !== 'OFFICIAL') return null;

    const today = this.tva.companyToday();
    const from = this.tva.companyBusinessDate(event.startDate);
    const last = this.tva.companyBusinessDate(event.endDate);
    const through = last < today ? last : today;
    const result: LeaveReevaluationResult = { written: [], unchanged: [], settled: [], failed: [] };
    if (from > through) return result;

    for (let d = from; d <= through; d = this.addDays(d, 1)) {
      try {
        const date = new Date(`${d}T00:00:00.000Z`);
        const [day, monthClose] = await Promise.all([
          this.prisma.dailyAttendance.findUnique({ where: { userId_date: { userId: event.userId, date } } }),
          this.prisma.attendanceMonthClose.findUnique({ where: { month: businessMonthOf(d) }, select: { status: true } }),
        ]);
        const reasons: string[] = describeSettlement({ day, monthClose });
        if ((day?.revision ?? 0) > 0) reasons.push('CORRECTED_DAY');
        if (reasons.length > 0) {
          result.settled.push({ businessDate: d, reasons });
          continue;
        }
        const out = await this.evaluator.evaluateAndPersist(event.userId, d);
        if (out.persisted) result.written.push(d);
        else if (out.reason === 'LOCKED') result.settled.push({ businessDate: d, reasons: ['LOCKED_DAY'] });
        else result.unchanged.push(d);
      } catch (error: any) {
        result.failed.push(d);
        this.logger.warn(`Leave re-evaluation failed for ${event.userId} ${d}: ${error?.message ?? error}`);
      }
    }

    // The event run reports settled days to HR once; the sweep repeats daily, so
    // it only records when it actually repaired or failed something.
    const settledToReport = source === 'event' ? result.settled : [];
    if (result.written.length || settledToReport.length || result.failed.length) {
      this.eventLogger.log({
        actorId: 'system',
        entityType: 'LeaveRequest',
        entityId: event.leaveId,
        action: OperationalAction.ATTENDANCE_LEAVE_REEVALUATED,
        metadata: { source, userId: event.userId, written: result.written, settled: result.settled, failed: result.failed },
      }).catch(() => {});
    }
    return result;
  }

  private addDays(date: string, days: number) {
    const d = new Date(`${date}T12:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
}
