import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { TVAService } from '../../../common/services/tva.service';
import { OperationalAction } from '../../../common/services/event-logger.service';
import { DailyAttendanceEvaluatorService } from '../../platform/attendance/evaluation/daily-attendance-evaluator.service';
import { lockAttendanceMonth } from '../../platform/attendance/evaluation/attendance-month-lock';
import { businessMonthOf, describeSettlement } from '../../platform/attendance/evaluation/attendance-settlement';

/** Why a day covered by approved leave still reads as absent. */
export type LeaveDayReviewReason = 'MONTH_CLOSED' | 'NOT_UPDATED';

/** What the evaluator answers when approved leave decided the day. */
const LEAVE_DECIDED = new Set<string>([
  'APPROVED_PAID_LEAVE',
  'APPROVED_UNPAID_LEAVE',
  'APPROVED_HALF_DAY_LEAVE',
  'APPROVED_PARTIALLY_FUNDED_LEAVE',
  'APPROVED_LEAVE_SETTLEMENT_PENDING',
]);

class LeaveDidNotDecideError extends Error {}

/**
 * Leave approved after its days were already stored (owner, 28 Dec 2026).
 *
 * The nightly jobs store and lock a day before a late approval arrives, so the
 * day would stay absent for good. After every final approval this works out
 * again that person's stored absent, unpaid (and, for half-day leave, half)
 * days the leave covers, through the one path allowed to revise a locked day.
 *
 * A month closed for payroll or sent to Finance is never changed: the day goes
 * on HR's review list instead (the event below, read by "Absent days to
 * check"). So does a day that could not be updated for any other reason.
 */
@Injectable()
export class LeaveDayUpdateService {
  private readonly logger = new Logger(LeaveDayUpdateService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly evaluator: DailyAttendanceEvaluatorService,
  ) {}

  /** Never throws: the approval is already saved and must stand on its own. */
  async afterApproval(leaveId: string, approverId: string): Promise<void> {
    try {
      const leave = await this.prisma.leaveRequest.findUnique({ where: { id: leaveId } });
      if (!leave || leave.status !== 'APPROVED') return;
      const dayOf = (at: Date) => new Date(`${this.tva.companyBusinessDate(at)}T00:00:00.000Z`);
      const days = await this.prisma.dailyAttendance.findMany({
        where: {
          userId: leave.userId,
          date: { gte: dayOf(leave.startDate), lte: dayOf(leave.endDate) },
          status: { in: leave.isHalfDay ? ['ABSENT', 'LWP', 'HALF_DAY'] : ['ABSENT', 'LWP'] },
          leaveRequestId: null,
        },
        select: { id: true, date: true },
        orderBy: { date: 'asc' },
      });
      for (const day of days) await this.updateDay(leave, day.id, day.date.toISOString().slice(0, 10), approverId);
    } catch (error: any) {
      this.logger.error(`Days of approved leave ${leaveId} were not updated: ${error?.message ?? error}`);
    }
  }

  private async updateDay(leave: { id: string; userId: string }, dayId: string, businessDate: string, approverId: string) {
    const event = { actorId: approverId, actorContext: 'SYSTEM_LEAVE_APPROVAL', entityType: 'DailyAttendance', entityId: dayId };
    const review = (client: any, reason: LeaveDayReviewReason) =>
      client.operationalEvent.create({
        data: { ...event, action: OperationalAction.ATTENDANCE_LEAVE_HR_REVIEW, metadata: { businessDate, leaveRequestId: leave.id, reason } },
      });
    try {
      await this.prisma.$transaction(async (tx: any) => {
        // Day first, then month: the order every correction uses. Holding the
        // month means payroll cannot close it between this check and the write.
        await tx.$queryRaw`SELECT id FROM "daily_attendance" WHERE id = ${dayId} FOR UPDATE`;
        const month = businessMonthOf(businessDate);
        await lockAttendanceMonth(tx, month);
        const [stored, monthClose] = await Promise.all([
          tx.dailyAttendance.findUnique({ where: { id: dayId } }),
          tx.attendanceMonthClose.findUnique({ where: { month }, select: { status: true } }),
        ]);
        if (!stored || stored.leaveRequestId) return;
        const settled = describeSettlement({ day: stored, monthClose });
        if (settled.includes('FINALIZED_MONTH') || settled.includes('SENT_MONTH')) {
          await review(tx, 'MONTH_CLOSED');
          return;
        }
        const { before, after, result } = await this.evaluator.reviseForApprovedCorrection(tx, leave.userId, businessDate, stored.lastRegularizationId);
        // HR's own decision on the day, or a second leave over it, can win over this leave: undo and let HR look.
        if (after.leaveRequestId !== leave.id || !LEAVE_DECIDED.has(result.calculationReason)) throw new LeaveDidNotDecideError(`the day reads ${result.calculationReason}`);
        const snapshot = (d: any) => ({ status: d.status, leaveRequestId: d.leaveRequestId, leaveDeducted: d.leaveDeducted, lwpDeducted: d.lwpDeducted, revision: d.revision });
        await tx.operationalEvent.create({
          data: {
            ...event,
            action: OperationalAction.ATTENDANCE_OFFICIAL_REVISED,
            fromState: before.status,
            toState: after.status,
            metadata: { businessDate, leaveRequestId: leave.id, wasLocked: before.locked === true, revision: after.revision },
            beforeValue: snapshot(before),
            afterValue: snapshot(after),
          },
        });
      }, { timeout: 30_000 });
    } catch (error: any) {
      this.logger.error(`${businessDate} did not follow approved leave ${leave.id}: ${error?.message ?? error}`);
      // One day failing never stops the next.
      await review(this.prisma, 'NOT_UPDATED').catch((e: any) => this.logger.error(`${businessDate} could not be listed for HR: ${e?.message ?? e}`));
    }
  }
}
