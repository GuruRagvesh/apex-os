import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { TVAService } from '../../../../common/services/tva.service';
import { WorkdayReminderSettingsService } from './workday-reminder-settings.service';
// THE SAME TWO SOURCES ATTENDANCE ITSELF READS. Not a second interpretation:
// DailyContextService is what BL-5 and the evaluator both resolve the shift and
// policy from, and DailyAttendanceEvaluatorService.evaluate() is the one place
// that already knows how to fold an approved correction over raw punch
// evidence. Reaching around either would let this subsystem's completion time
// disagree with what Attendance itself would say.
import { DailyContextService } from '../../attendance/context/daily-context.service';
import { DailyAttendanceEvaluatorService } from '../../attendance/evaluation/daily-attendance-evaluator.service';
// The attendance domain already parses a policy time. A second parser here
// would be a second place for '10:30' to mean something slightly different.
import { minutesOfDay } from '../../attendance/vnext/attendance-units';
// THE LOCKED RESOLVER. Shift value wins, else AttendancePolicy's, else the
// system fallback -- exactly what the Settings screen shows as
// resolvedRequiredPresenceMinutes. Reusing it means a divergence between the
// two policy records can never make the reminder ring at a different required
// presence than Attendance itself would report.
import { resolveRequiredPresence } from '../../attendance/settings/attendance-policy-settings';
import {
  WORKDAY_REMINDER_DELIVERIES,
  type WorkdayReminderDelivery,
} from './workday-reminder-delivery.interface';
import {
  ACTIVE_STATUSES,
  DELIVERY_CLAIM_LEASE_MS,
  REMINDER_BATCH_SIZE,
  TRUTH_FAILURE_REASON,
  buildPresentation,
  isStale,
  isTerminal,
  maySnooze,
  mayRingAgain,
  nextDueAt,
  nextRingAt,
  outcomeFor,
  presentationKey,
  requestSnooze,
  ringsRemaining,
  snoozesRemaining,
  completionTrigger,
  type CompletionSummary,
  type CompletionUnresolved,
  type ReminderPresentation,
  type TruthFailure,
  type WorkdayReminderAction,
} from './workday-reminder.types';

/**
 * Workday reminders — the domain.
 *
 * WHAT THIS SUBSYSTEM IS ALLOWED TO DO
 *
 * Create, deliver, and resolve nudges. That is all. It reads attendance state
 * to decide whether a nudge is still warranted; it writes none of it. The one
 * place an employee action changes the world — resuming work, ending the day —
 * the authoritative operation is performed by WorkdayService and passed in as a
 * function, so this class cannot reach anything else on it. See resumeFrom-
 * Reminder for why that shape was chosen over an injected service.
 *
 * DELIVERY IS AT-LEAST-ONCE
 *
 * A claim lease, a truth check at delivery time, and a compare-and-swap
 * completion. An interrupted attempt is retried rather than lost, because an
 * employee who hears nothing is the failure this feature exists to prevent, and
 * hearing the same reminder refreshed is not a failure at all — the client
 * dedupes on presentationKey, which folds in the snooze count precisely so that
 * a re-delivery and a next-delivery stay different things.
 */

/**
 * The statuses an authoritative act may resolve FROM.
 *
 * CANCELLED is included, and that is not a loosening. Ending the break is what
 * cancels the break's reminder -- WorkdayService.endBreak fires cancelForBreak-
 * End in its post-commit hook -- so by the time resumeFromReminder gets to
 * record what the employee did, the row it wants to write to already says
 * CANCELLED. Refusing that transition would leave every reminder an employee
 * actually acted on recorded as "the world moved on", losing the one fact this
 * subsystem exists to capture.
 *
 * ACKNOWLEDGED is deliberately NOT here. That is somebody's earlier decision,
 * and overwriting it is the thing the idempotency guard is for.
 */
const AFTER_AUTHORITATIVE_ACT = [...ACTIVE_STATUSES, 'CANCELLED'] as const;

export const REMINDER_EVENTS = {
  SCHEDULED: 'WORKDAY_REMINDER_SCHEDULED',
  DELIVERED: 'WORKDAY_REMINDER_DELIVERED',
  ACTIONED: 'WORKDAY_REMINDER_ACTIONED',
  RESOLVED_BY_WORLD: 'WORKDAY_REMINDER_CANCELLED',
  EXPIRED: 'WORKDAY_REMINDER_EXPIRED',
} as const;

interface ReminderRow {
  id: string;
  userId: string;
  workSessionId: string;
  breakLogId: string | null;
  type: 'BREAK_RESUME' | 'WORKDAY_END';
  dueAt: Date;
  status: string;
  snoozeCount: number;
  maxSnoozes: number;
  ringAttempt: number;
  maxRingAttempts: number;
  deliveryClaimId: string | null;
  deliveryClaimedAt: Date | null;
  deliveryAttemptCount: number;
  soundKey: string;
  firstSentAt: Date | null;
  lastSentAt: Date | null;
  acknowledgedAt: Date | null;
  action: string | null;
}

export type TruthResult =
  | {
      ok: true;
      breakMinutes?: number;
      scheduledEndLabel?: string;
      /** WORKDAY_END only. Null when the day's numbers are not trustworthy. */
      completion?: CompletionSummary | null;
    }
  | { ok: false; failure: TruthFailure };

@Injectable()
export class WorkdayReminderService {
  private readonly logger = new Logger('WorkdayReminders');

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: WorkdayReminderSettingsService,
    private readonly eventLogger: EventLoggerService,
    private readonly tva: TVAService,
    // Both READ-ONLY, and both here for one reason: the completion trigger
    // must answer exactly as Attendance itself would, never a second opinion.
    private readonly dailyContext: DailyContextService,
    private readonly evaluator: DailyAttendanceEvaluatorService,
    @Inject(WORKDAY_REMINDER_DELIVERIES)
    private readonly channels: WorkdayReminderDelivery[],
  ) {}

  private get table() {
    return (this.prisma as any).workdayReminder;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Scheduling
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * One reminder for one break, created when the break starts.
   *
   * Returns null rather than throwing when reminders are off or the row already
   * exists. Every caller is a post-commit hook on the authoritative break flow,
   * and a reminder that could not be created must never be able to fail a break
   * that has already been recorded.
   *
   * The unique partial index on breakLogId is what actually guarantees one
   * lifecycle per break; the pre-check below only saves a round trip in the
   * common case. Two devices racing to start the same break is a race the
   * database settles, not this method.
   */
  async scheduleBreakReminder(input: {
    userId: string;
    workSessionId: string;
    breakLogId: string;
    startedAt: Date;
  }): Promise<ReminderRow | null> {
    const settings = await this.settings.companySettings();
    if (!settings.enabled || !settings.breakRemindersEnabled) return null;

    const soundKey = await this.settings.resolveSoundFor(input.userId);
    const dueAt = new Date(
      input.startedAt.getTime() + settings.firstReminderAfterMinutes * 60 * 1000,
    );

    try {
      const created: ReminderRow = await this.table.create({
        data: {
          userId: input.userId,
          workSessionId: input.workSessionId,
          breakLogId: input.breakLogId,
          type: 'BREAK_RESUME',
          dueAt,
          status: 'SCHEDULED',
          // Snapshotted, both of them: HR changing a company limit mid-break
          // must not change the deal this reminder started with.
          maxSnoozes: settings.maximumSnoozes,
          maxRingAttempts: settings.automaticRingCount,
          soundKey,
        },
      });
      this.audit(input.userId, created.id, REMINDER_EVENTS.SCHEDULED, {
        type: 'BREAK_RESUME',
        dueAt: dueAt.toISOString(),
        afterMinutes: settings.firstReminderAfterMinutes,
      });
      return created;
    } catch (err: any) {
      // P2002 here means the index did its job: a reminder for this break
      // already exists, which is the state we wanted anyway.
      if (err?.code !== 'P2002') throw err;
      return null;
    }
  }

  /**
   * WHEN THIS EMPLOYEE WILL HAVE COMPLETED THEIR REQUIRED OFFICE PRESENCE.
   *
   * Read from ATTENDANCE, not from the Workday engine:
   *
   *     max(attendance punch in, shift start) + minimum working minutes
   *
   * Every part of that matters. The punch is attendance's own evidence of
   * arrival, not the moment somebody logged in. The max stops an early arriver
   * finishing early -- the company day had not started yet. And the required
   * span is PRESENCE, so breaks do not move it: an employee who takes a long
   * lunch has still been present for nine hours at the same clock time, and
   * telling them otherwise would be reporting the Workday engine's effective
   * work under an attendance heading.
   *
   * UNRESOLVED IS NOT A REASON TO GUESS. Without a punch, a shift, or a
   * configured span there is no completion time, and the honest answer is
   * silence. A banner saying somebody finished their day is a statement about
   * their attendance record; inventing one from missing data says something the
   * record does not.
   */
  async resolveCompletionAt(
    userId: string,
    businessDate: string,
  ): Promise<{ at: Date | null; unresolved: CompletionUnresolved | null }> {
    const at0 = new Date(`${businessDate}T00:00:00.000Z`);

    const [context, evaluated] = await Promise.all([
      // The shift and the policy, effective-dated the same way every other
      // Attendance surface reads them.
      this.dailyContext.resolveDailyContext(userId, at0),
      // THE EFFECTIVE PUNCH IN, corrections included. This is a READ, never
      // persisted here: evaluate() folds an HR-approved correction over the
      // raw punch evidence exactly as the official record would, so calling it
      // is reusing Attendance's own answer rather than re-deriving one that can
      // drift from it. Untouched raw evidence when no correction exists.
      this.evaluator.evaluate(userId, businessDate),
    ]);

    // BOTH OR NEITHER, per the locked resolver: a shift figure wins, an
    // AttendancePolicy figure is the fallback, and the system default under
    // that is the same 540 the Settings screen would show as
    // SYSTEM_FALLBACK. Nothing here invents a number Attendance would not.
    const requiredPresenceMinutes = resolveRequiredPresence(
      context.shift?.minimumWorkingMinutes ?? null,
      context.attendancePolicy?.minimumWorkingMinutes ?? null,
    ).minutes;

    const trigger = completionTrigger({
      // Minutes since the company day began, which is what the shift start is
      // also expressed in. Comparing an instant to a wall-clock string without
      // this step is how a punch ends up 5.5 hours from where it belongs.
      punchInMinutes: evaluated.punchInAt
        ? this.tva.elapsedMinutes(this.tva.companyDayStart(evaluated.punchInAt), evaluated.punchInAt)
        : null,
      // Official start has no AttendancePolicy fallback -- it is not a
      // concept that policy record carries -- so an unassigned shift stays
      // unresolved rather than borrowing a time from somewhere it was never
      // configured.
      officialStartMinutes: context.shift ? minutesOfDay(context.shift.startTime) : null,
      requiredPresenceMinutes,
    });

    if (trigger.completesAtMinutes === null) {
      return { at: null, unresolved: trigger.unresolved };
    }

    // Minutes from midnight back into a company instant, so a completion past
    // midnight lands on the right day rather than wrapping to this morning.
    const hh = Math.floor(trigger.completesAtMinutes / 60);
    const mm = trigger.completesAtMinutes % 60;
    const sameDay = this.tva.companyInstantAt(
      businessDate,
      `${String(hh % 24).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    );
    if (!sameDay) return { at: null, unresolved: 'NO_ARRIVAL_POLICY' };
    const overflowDays = Math.floor(hh / 24);
    const at =
      overflowDays === 0
        ? sameDay
        : new Date(sameDay.getTime() + overflowDays * 24 * 60 * 60 * 1000);
    return { at, unresolved: null };
  }

  /**
   * One completion reminder per workday.
   *
   * Safe to call more than once -- from the workday start and again when the
   * punch lands -- because the partial unique index permits exactly one
   * WORKDAY_END row per session and a second attempt is swallowed. That
   * matters: at login there is often no punch yet, so the first call resolves
   * to nothing and the second is the one that succeeds.
   */
  async scheduleWorkdayEndReminder(input: {
    userId: string;
    workSessionId: string;
    businessDate: string;
    now: Date;
    /** Overrides the attendance lookup. Tests pass it; production does not. */
    completesAt?: Date | null;
  }): Promise<ReminderRow | null> {
    const settings = await this.settings.companySettings();
    if (!settings.enabled || !settings.workdayEndRemindersEnabled) return null;

    const dueAt =
      input.completesAt !== undefined
        ? input.completesAt
        : (await this.resolveCompletionAt(input.userId, input.businessDate)).at;
    if (!dueAt) return null;

    // Somebody whose required presence is already behind them would otherwise
    // be congratulated the instant they start.
    if (dueAt.getTime() <= input.now.getTime()) return null;

    const soundKey = await this.settings.resolveSoundFor(input.userId);

    try {
      const created: ReminderRow = await this.table.create({
        data: {
          userId: input.userId,
          workSessionId: input.workSessionId,
          breakLogId: null,
          type: 'WORKDAY_END',
          dueAt,
          status: 'SCHEDULED',
          // A completion neither snoozes nor repeats. Both limits say so.
          maxSnoozes: 0,
          maxRingAttempts: 1,
          soundKey,
        },
      });
      this.audit(input.userId, created.id, REMINDER_EVENTS.SCHEDULED, {
        type: 'WORKDAY_END',
        dueAt: dueAt.toISOString(),
        basis: 'ATTENDANCE_REQUIRED_PRESENCE',
      });
      return created;
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
      return null;
    }
  }

  /**
   * An HR-approved correction can move WHEN a completion was expected, after
   * the reminder for it already exists.
   *
   * ONLY A PENDING REMINDER MOVES. A row already SENT or ACKNOWLEDGED
   * describes something that already happened -- the employee was told their
   * day was complete -- and a correction does not un-happen that; resurrecting
   * a resolved reminder because the underlying time moved would be a second,
   * silent notification for an event the employee has already seen answered. A
   * CANCELLED or EXPIRED row is equally left alone: something already decided
   * it was not going to fire.
   *
   * The workSessionIds are the caller's, deliberately. DailyAttendance already
   * knows which sessions compose a business date -- reviseForApprovedCorrection
   * computes exactly that set as part of writing the revision -- so this method
   * is not a second place that decides what "this day's sessions" means.
   *
   * BEST-EFFORT. A reminder is an operational nudge, not the attendance record
   * itself; a failure here must never unwind or block an HR-approved
   * correction, which is why every caller wraps this in its own try/catch.
   */
  async rescheduleCompletionForCorrection(input: {
    userId: string;
    businessDate: string;
    workSessionIds: string[];
  }): Promise<{ updated: boolean; cancelled: boolean }> {
    if (input.workSessionIds.length === 0) return { updated: false, cancelled: false };

    const pending: ReminderRow | null = await this.table.findFirst({
      where: {
        type: 'WORKDAY_END',
        status: { in: ['SCHEDULED', 'SNOOZED'] },
        workSessionId: { in: input.workSessionIds },
      },
    });
    if (!pending) return { updated: false, cancelled: false };

    const { at } = await this.resolveCompletionAt(input.userId, input.businessDate);

    if (!at) {
      // The correction removed the very evidence the reminder was counting
      // on -- a punch it relied on was cleared, say. A reminder with no basis
      // left behind is cancelled outright rather than left pointing at
      // whatever time it last happened to hold.
      const res = await this.table.updateMany({
        where: { id: pending.id, status: pending.status },
        data: { status: 'CANCELLED' },
      });
      if (res.count === 1) {
        this.audit(input.userId, pending.id, REMINDER_EVENTS.RESOLVED_BY_WORLD, {
          type: 'WORKDAY_END',
          reason: 'CORRECTION_REMOVED_COMPLETION_BASIS',
        });
      }
      return { updated: false, cancelled: res.count === 1 };
    }

    // Guarded by the status this row actually holds, so a reminder that fired
    // -- or was stopped -- in the moment between the read above and this write
    // is left exactly as it is rather than being quietly rewound.
    const res = await this.table.updateMany({
      where: { id: pending.id, status: pending.status },
      data: { dueAt: at },
    });
    if (res.count === 1) {
      this.audit(input.userId, pending.id, REMINDER_EVENTS.SCHEDULED, {
        type: 'WORKDAY_END',
        dueAt: at.toISOString(),
        basis: 'ATTENDANCE_CORRECTION_RESCHEDULE',
      });
    }
    return { updated: res.count === 1, cancelled: false };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Cancellation — the world moved on
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * The break ended, so there is nothing left to remind anybody about.
   *
   * Called from the post-commit half of endBreak. It is not the only defence:
   * validateReminderTruth re-checks at delivery time, so a reminder survives
   * this call failing and still refuses to fire for a break that has closed.
   */
  async cancelForBreakEnd(breakLogId: string): Promise<number> {
    const res = await this.table.updateMany({
      where: { breakLogId, status: { in: ACTIVE_STATUSES } },
      data: { status: 'CANCELLED' },
    });
    return res.count;
  }

  /** The workday closed — by the employee, by the scheduler, or by an admin. */
  async cancelForWorkdayEnd(workSessionId: string): Promise<number> {
    const res = await this.table.updateMany({
      where: { workSessionId, status: { in: ACTIVE_STATUSES } },
      data: { status: 'CANCELLED' },
    });
    return res.count;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // The scheduler's half
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Take ownership of everything due, one batch, without blocking.
   *
   * FOR UPDATE SKIP LOCKED is what makes two backend instances safe: each takes
   * a disjoint set and neither waits on the other. Without it, two workers
   * would either deliver the same alarm twice in the same second — which the
   * presentation key hides but the audit log would not — or serialise behind
   * one another every minute forever.
   *
   * The claim token written here is the other half. A worker that stalls past
   * the lease has its rows taken by somebody else, and its own late completion
   * is then refused, because completeDelivery compares the token.
   */
  async claimDueReminders(now: Date, batchSize = REMINDER_BATCH_SIZE): Promise<ReminderRow[]> {
    const claimId = randomUUID();
    const limit = Math.max(1, Math.min(500, Math.floor(batchSize)));

    const rows = await this.prisma.$queryRaw<ReminderRow[]>`
      WITH due AS (
        SELECT "id" FROM "workday_reminders"
        WHERE "status" IN ('SCHEDULED', 'SNOOZED')
          AND "dueAt" <= ${now}
        ORDER BY "dueAt" ASC
        LIMIT ${limit}::bigint
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "workday_reminders" r
      SET "status" = 'DELIVERING',
          "deliveryClaimId" = ${claimId},
          "deliveryClaimedAt" = ${now},
          "deliveryAttemptCount" = r."deliveryAttemptCount" + 1,
          "updatedAt" = ${now}
      FROM due
      WHERE r."id" = due."id"
      RETURNING r.*;
    `;

    return rows;
  }

  /**
   * Give back what a dead worker is still holding.
   *
   * Reverts to SCHEDULED, never to SNOOZED — even for a row whose snoozeCount
   * is greater than zero. SNOOZED records something an employee did, and a
   * crashed delivery is not that. The snooze count itself is untouched, so the
   * presentation key is unchanged and the client refreshes rather than sounding
   * a second time.
   */
  async reclaimStaleDeliveries(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - DELIVERY_CLAIM_LEASE_MS);
    const res = await this.table.updateMany({
      where: {
        status: 'DELIVERING',
        OR: [{ deliveryClaimedAt: { lt: cutoff } }, { deliveryClaimedAt: null }],
      },
      data: { status: 'SCHEDULED', deliveryClaimId: null, deliveryClaimedAt: null },
    });
    if (res.count > 0) {
      this.logger.warn(`[reminders] reclaimed ${res.count} stale delivery claim(s)`);
    }
    return res.count;
  }

  /**
   * Is this reminder still about something true.
   *
   * Read at delivery time, not at claim time, because the gap between the two
   * is exactly where somebody resumes work from another tab. Everything here is
   * a READ of attendance state; nothing in this subsystem writes it.
   */
  async validateReminderTruth(reminder: ReminderRow, now: Date): Promise<TruthResult> {
    if (isTerminal(reminder.status as any)) return { ok: false, failure: 'REMINDER_RESOLVED' };
    if (isStale(reminder.dueAt, now)) return { ok: false, failure: 'TOO_LATE' };

    const session = await this.prisma.workSession.findUnique({
      where: { id: reminder.workSessionId },
      select: { id: true, status: true, logoutAt: true },
    });
    const closed =
      !session || !!session.logoutAt || ['LOGGED_OUT', 'AUTO_CLOSED'].includes(session.status);
    if (closed) return { ok: false, failure: 'SESSION_CLOSED' };

    if (reminder.type === 'WORKDAY_END') {
      // Read again rather than derived from dueAt: a snooze moves dueAt, and
      // "scheduled to end at 18:40" would be a sentence about the snooze rather
      // than about the shift. Null is fine -- the copy has a form without it.
      const scheduledEndLabel =
        (await this.settings.resolveScheduledEndFor(reminder.userId)) ?? undefined;
      return { ok: true, scheduledEndLabel };
    }

    if (!reminder.breakLogId) return { ok: false, failure: 'BREAK_ALREADY_ENDED' };
    const breakLog = await this.prisma.breakLog.findUnique({
      where: { id: reminder.breakLogId },
      select: { id: true, startAt: true, endAt: true },
    });
    if (!breakLog || breakLog.endAt !== null) {
      return { ok: false, failure: 'BREAK_ALREADY_ENDED' };
    }
    // The break row is open but the session says otherwise. Trust the stricter
    // of the two and stay quiet: waking somebody who is already back at work is
    // the annoyance that gets a feature switched off.
    if (session.status !== 'ON_BREAK') return { ok: false, failure: 'NO_LONGER_ON_BREAK' };

    const breakMinutes = Math.max(
      0,
      Math.floor((now.getTime() - breakLog.startAt.getTime()) / 60000),
    );
    return { ok: true, breakMinutes };
  }

  /**
   * Record the result of one attempt, if we still own it.
   *
   * A compare-and-swap on the claim token. A worker that woke up after its
   * lease expired finds the row taken and writes nothing, which is what stops
   * it from marking SENT a reminder that somebody else is mid-way through
   * delivering — or worse, from clearing a claim that is currently live.
   */
  async completeDelivery(input: {
    reminderId: string;
    claimId: string;
    handedOff: boolean;
    hadFirstSend: boolean;
    now: Date;
    /** The ring cycle this row is in. Absent means do not re-arm. */
    cycle?: { ringAttempt: number; maxRingAttempts: number; repeatIntervalMinutes: number } | null;
  }): Promise<boolean> {
    // A DELIVERED RING ADVANCES THE CYCLE; A FAILED TRANSPORT DOES NOT.
    //
    // The distinction matters more than it looks. A socket that was not there
    // is the same alarm still owed, so it goes back in the queue at the same
    // ringAttempt and the employee still gets three audible rings. Counting a
    // failed hand-off as a ring would silently spend the cycle on alarms nobody
    // heard, which is precisely the failure this feature exists to prevent.
    let data: Record<string, any>;

    if (!input.handedOff) {
      // Back into the queue. The next pass re-checks truth and tries again.
      data = { status: 'SCHEDULED', deliveryClaimId: null, deliveryClaimedAt: null };
    } else {
      const cycle = input.cycle ?? null;
      const rung = (cycle?.ringAttempt ?? 0) + 1;
      const mayRepeat =
        cycle !== null && mayRingAgain({ ringAttempt: rung, maxRingAttempts: cycle.maxRingAttempts });

      data = {
        lastSentAt: input.now,
        ...(input.hadFirstSend ? {} : { firstSentAt: input.now }),
        ringAttempt: rung,
        deliveryClaimId: null,
        deliveryClaimedAt: null,
        ...(mayRepeat
          ? {
              // Re-armed for the next automatic ring. SCHEDULED rather than
              // SENT is what makes the scheduler pick it up again; nothing else
              // needs to know a repeat is pending.
              status: 'SCHEDULED',
              dueAt: nextRingAt(input.now, cycle.repeatIntervalMinutes),
            }
          : {
              // The cycle is spent. The row stays SENT and the system says no
              // more, until the employee does something.
              status: 'SENT',
            }),
      };
    }

    const res = await this.table.updateMany({
      where: { id: input.reminderId, deliveryClaimId: input.claimId, status: 'DELIVERING' },
      data,
    });
    return res.count === 1;
  }

  /** Close a reminder the world has overtaken, if we still own the claim. */
  private async resolveWithoutDelivery(
    reminder: ReminderRow,
    claimId: string,
    failure: TruthFailure,
  ): Promise<void> {
    const status = outcomeFor(failure);
    const res = await this.table.updateMany({
      where: { id: reminder.id, deliveryClaimId: claimId, status: 'DELIVERING' },
      data: { status, deliveryClaimId: null, deliveryClaimedAt: null },
    });
    if (res.count === 1) {
      this.audit(
        reminder.userId,
        reminder.id,
        status === 'EXPIRED' ? REMINDER_EVENTS.EXPIRED : REMINDER_EVENTS.RESOLVED_BY_WORLD,
        { type: reminder.type, failure, reason: TRUTH_FAILURE_REASON[failure] },
      );
    }
  }

  /**
   * One scheduler pass. Reclaim, claim, then attempt each claimed row.
   *
   * The whole pass is driven from here rather than from the cron class so that
   * the ordering — reclaim BEFORE claim, so a recovered row is eligible in the
   * same tick rather than a minute later — is a property of the domain and not
   * of how somebody wrote the scheduler.
   */
  async runDueReminders(now: Date = this.tva.now()): Promise<{
    reclaimed: number;
    claimed: number;
    delivered: number;
    resolved: number;
    failed: number;
  }> {
    // The master switch is checked HERE as well as at scheduling. Switching the
    // subsystem off must silence rows that already exist, not merely stop new
    // ones being written -- otherwise turning it off during a break still rings
    // that break's alarm, and the person who switched it off is left believing
    // the control does not work.
    const settings = await this.settings.companySettings();
    if (!settings.enabled) {
      return { reclaimed: 0, claimed: 0, delivered: 0, resolved: 0, failed: 0 };
    }

    const reclaimed = await this.reclaimStaleDeliveries(now);
    const claimed = await this.claimDueReminders(now);

    let delivered = 0;
    let resolved = 0;
    let failed = 0;

    for (const reminder of claimed) {
      const claimId = reminder.deliveryClaimId as string;
      try {
        const truth = await this.validateReminderTruth(reminder, now);
        // `=== false` rather than `!truth.ok`: this project compiles with
        // strictNullChecks off, where only an explicit discriminant comparison
        // narrows the union reliably.
        if (truth.ok === false) {
          await this.resolveWithoutDelivery(reminder, claimId, truth.failure);
          resolved += 1;
          continue;
        }

        const settings = await this.settings.companySettings();
        const presentation = buildPresentation({
          id: reminder.id,
          type: reminder.type,
          snoozeCount: reminder.snoozeCount,
          maxSnoozes: reminder.maxSnoozes,
          // 1-based for the reader: the ring being delivered now, not the count
          // of ones already done.
          ringAttempt: reminder.ringAttempt + 1,
          maxRingAttempts: reminder.maxRingAttempts,
          soundKey: reminder.soundKey,
          dueAt: reminder.dueAt,
          deliveryAttemptCount: reminder.deliveryAttemptCount,
          breakMinutes: truth.breakMinutes,
          completedAtLabel: truth.scheduledEndLabel,
          completion: truth.completion ?? null,
          snoozeChoices: settings.allowedSnoozeMinutes,
        });

        const handedOff = await this.attemptDelivery(reminder.userId, presentation);
        const wrote = await this.completeDelivery({
          reminderId: reminder.id,
          claimId,
          handedOff,
          hadFirstSend: reminder.firstSentAt !== null,
          now,
          // A COMPLETION NEVER REPEATS. It reports something that has already
          // happened, so there is no second thing to say about it.
          cycle:
            reminder.type === 'BREAK_RESUME'
              ? {
                  ringAttempt: reminder.ringAttempt,
                  maxRingAttempts: reminder.maxRingAttempts,
                  repeatIntervalMinutes: settings.automaticRepeatIntervalMinutes,
                }
              : null,
        });

        if (handedOff) {
          delivered += 1;
          // Only the FIRST hand-off is audited. A retry of the same obligation
          // is delivery mechanics, and logging every one would bury the fact
          // worth finding later: that this employee was nudged at all.
          if (wrote && reminder.firstSentAt === null) {
            this.audit(reminder.userId, reminder.id, REMINDER_EVENTS.DELIVERED, {
              type: reminder.type,
              presentationKey: presentation.presentationKey,
              attempt: reminder.deliveryAttemptCount,
            });
          }
        } else {
          failed += 1;
        }
      } catch (err: any) {
        // One bad row must not stop the batch. The claim lapses and the next
        // pass retries it, which is the whole point of the lease.
        failed += 1;
        this.logger.error(`[reminders] ${reminder.id} failed: ${err?.message}`);
      }
    }

    return { reclaimed, claimed: claimed.length, delivered, resolved, failed };
  }

  /**
   * Offer the reminder to every channel that believes it can reach the user.
   *
   * Every channel is tried, not just the first that succeeds. Today there is
   * one, so the distinction is theoretical; once push exists it will not be,
   * and "the tab was open so we did not also ring the phone" is precisely the
   * behaviour that makes somebody miss the end of their workday.
   */
  private async attemptDelivery(
    userId: string,
    presentation: ReminderPresentation,
  ): Promise<boolean> {
    let any = false;
    for (const channel of this.channels) {
      try {
        if (!(await channel.canReach(userId))) continue;
        const outcome = await channel.deliver({ userId, presentation });
        if (outcome.handedOff) any = true;
        else {
          this.logger.warn(
            `[reminders] ${channel.channel} could not deliver ${presentation.reminderId}: ${outcome.detail}`,
          );
        }
      } catch (err: any) {
        this.logger.error(`[reminders] ${channel.channel} threw: ${err?.message}`);
      }
    }
    return any;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Employee actions
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * The reminder, if it is this employee's and still open.
   *
   * Ownership is checked by loading with the userId in the WHERE rather than by
   * loading and comparing: a 404 for somebody else's reminder tells them
   * nothing about whether it exists.
   */
  private async ownedReminder(userId: string, reminderId: string): Promise<ReminderRow> {
    const reminder: ReminderRow | null = await this.table.findFirst({
      where: { id: reminderId, userId },
    });
    if (!reminder) throw new NotFoundException('Reminder not found');
    return reminder;
  }

  /**
   * Push it forward, if there is a push left.
   *
   * SNOOZING GRANTS NO BREAK TIME. It moves a notification and nothing else;
   * the break is still running and the attendance engine will read it from
   * punch evidence exactly as it would have.
   *
   * The conditional update on snoozeCount makes two devices tapping snooze at
   * once idempotent rather than a double push: the second finds the count has
   * moved and returns the current state instead of adding five more minutes
   * nobody asked for.
   */
  /**
   * Postpone, by a duration the employee chose from the offered menu.
   *
   * THE DURATION IS NOT THE CLIENT'S TO INVENT. It is checked against the
   * configured choices, because "snooze" and "postpone by whatever number you
   * send" are different features and only one of them was approved.
   *
   * A snooze STARTS A NEW RING CYCLE. The employee has been told the system
   * will speak again in five or ten minutes, and when it does it should be
   * willing to insist as many times as a first alarm would -- not stay silent
   * because an earlier cycle had already used its repeats.
   */
  async snooze(userId: string, reminderId: string, minutes: unknown) {
    const reminder = await this.ownedReminder(userId, reminderId);
    if (isTerminal(reminder.status as any)) {
      return this.stateOf(reminder, 'This reminder is already finished with.');
    }
    if (reminder.type !== 'BREAK_RESUME') {
      throw new BadRequestException('That reminder cannot be snoozed.');
    }

    const settings = await this.settings.companySettings();
    const request = requestSnooze(reminder, minutes, settings.allowedSnoozeMinutes);
    if (!request.allowed) {
      throw new BadRequestException(request.reason ?? 'That snooze is not available.');
    }

    const now = this.tva.now();
    const due = nextDueAt(now, request.minutes as number);

    const res = await this.table.updateMany({
      where: { id: reminder.id, userId, snoozeCount: reminder.snoozeCount },
      data: {
        status: 'SNOOZED',
        snoozeCount: reminder.snoozeCount + 1,
        // The new cycle starts from nothing.
        ringAttempt: 0,
        dueAt: due,
        action: 'SNOOZE',
        deliveryClaimId: null,
        deliveryClaimedAt: null,
      },
    });

    if (res.count === 0) {
      const fresh = await this.ownedReminder(userId, reminderId);
      return this.stateOf(fresh, 'Already snoozed.');
    }

    this.audit(userId, reminder.id, REMINDER_EVENTS.ACTIONED, {
      action: 'SNOOZE',
      type: reminder.type,
      snoozeCount: reminder.snoozeCount + 1,
      maxSnoozes: reminder.maxSnoozes,
      snoozeMinutes: request.minutes,
      // Recorded so a later reading can tell an employee who was insisted at
      // from one who chose to postpone.
      ringsIgnoredBeforeSnooze: reminder.ringAttempt,
      dueAt: due.toISOString(),
    });

    const updated = await this.ownedReminder(userId, reminderId);
    return this.stateOf(updated, `Reminder snoozed for ${request.minutes} minutes.`);
  }

  /**
   * Silence it, and change nothing else.
   *
   * The employee is still on break, and this records that they chose to stay
   * there. That is a different fact from resuming work, and keeping the two
   * apart is the reason the action enum exists at all — a boolean
   * acknowledgement would have lost exactly the distinction worth having.
   */
  async stopAlarm(userId: string, reminderId: string) {
    return this.resolve(userId, reminderId, 'STOP_ALARM', 'Alarm stopped. You are still on break.');
  }

  /** The end-of-day nudge, acknowledged without ending the day. */
  async dismissWorkdayEnd(userId: string, reminderId: string) {
    const reminder = await this.ownedReminder(userId, reminderId);
    if (reminder.type !== 'WORKDAY_END') {
      throw new BadRequestException('That reminder cannot be dismissed.');
    }
    return this.resolve(userId, reminderId, 'DISMISS', 'Reminder dismissed.');
  }

  /**
   * Resume work from the reminder.
   *
   * THE AUTHORITATIVE ACT IS PASSED IN, NOT INJECTED.
   *
   * WorkdayService already depends on this class in order to schedule, so
   * injecting it back would be a cycle. Taking the operation as a function
   * inverts the dependency without a forwardRef, and buys something better than
   * tidiness: this class is handed one closure and therefore cannot reach any
   * other part of the workday engine, now or after somebody refactors.
   *
   * Ordering is the point. The break is closed FIRST, by its real owner, and
   * only a success marks the reminder resolved. If endBreak throws, nothing is
   * recorded and the reminder stays live — which is correct, because the
   * employee is in fact still on break.
   */
  async resumeFromReminder(
    userId: string,
    reminderId: string,
    performResume: () => Promise<any>,
  ) {
    const reminder = await this.ownedReminder(userId, reminderId);
    if (reminder.type !== 'BREAK_RESUME') {
      throw new BadRequestException('That reminder is not about a break.');
    }
    if (isTerminal(reminder.status as any)) {
      return this.stateOf(reminder, 'This reminder is already finished with.');
    }

    await performResume();
    return this.resolve(userId, reminderId, 'RESUME_WORK', 'Welcome back.', AFTER_AUTHORITATIVE_ACT);
  }

  /** End the workday from the reminder. Same ordering rule as resume. */
  async endWorkdayFromReminder(
    userId: string,
    reminderId: string,
    performEnd: () => Promise<any>,
  ) {
    const reminder = await this.ownedReminder(userId, reminderId);
    if (reminder.type !== 'WORKDAY_END') {
      throw new BadRequestException('That reminder is not about ending the workday.');
    }
    if (isTerminal(reminder.status as any)) {
      return this.stateOf(reminder, 'This reminder is already finished with.');
    }

    await performEnd();
    return this.resolve(
      userId,
      reminderId,
      'END_WORKDAY',
      'Workday ended.',
      AFTER_AUTHORITATIVE_ACT,
    );
  }

  /**
   * Terminal, once.
   *
   * The status guard makes every action idempotent: a second tap on a flaky
   * connection writes nothing and returns the same answer, rather than
   * overwriting what the employee actually did with whatever arrived last.
   */
  private async resolve(
    userId: string,
    reminderId: string,
    action: WorkdayReminderAction,
    message: string,
    from: readonly string[] = ACTIVE_STATUSES,
  ) {
    const now = this.tva.now();
    const res = await this.table.updateMany({
      where: { id: reminderId, userId, status: { in: from } },
      data: {
        status: 'ACKNOWLEDGED',
        acknowledgedAt: now,
        action,
        deliveryClaimId: null,
        deliveryClaimedAt: null,
      },
    });

    const reminder = await this.ownedReminder(userId, reminderId);
    if (res.count === 1) {
      this.audit(userId, reminderId, REMINDER_EVENTS.ACTIONED, {
        action,
        type: reminder.type,
        snoozeCount: reminder.snoozeCount,
      });
    }
    return this.stateOf(reminder, message);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Reads
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * What this employee currently owes a response to.
   *
   * Read on reconnect, because an at-least-once socket that was disconnected
   * when the alarm fired delivered nothing. Only SENT rows are returned: a
   * SCHEDULED one is not yet due, and presenting it early would be the client
   * inventing an alarm.
   */
  async activeForUser(userId: string): Promise<ReminderPresentation[]> {
    const settings = await this.settings.companySettings();
    const rows: ReminderRow[] = await this.table.findMany({
      where: { userId, status: 'SENT' },
      orderBy: { dueAt: 'asc' },
      take: 10,
    });

    const out: ReminderPresentation[] = [];
    for (const reminder of rows) {
      const truth = await this.validateReminderTruth(reminder, this.tva.now());
      if (!truth.ok) continue;
      out.push(
        buildPresentation({
          id: reminder.id,
          type: reminder.type,
          snoozeCount: reminder.snoozeCount,
          maxSnoozes: reminder.maxSnoozes,
          // 1-based for the reader: the ring being delivered now, not the count
          // of ones already done.
          ringAttempt: reminder.ringAttempt + 1,
          maxRingAttempts: reminder.maxRingAttempts,
          soundKey: reminder.soundKey,
          dueAt: reminder.dueAt,
          deliveryAttemptCount: reminder.deliveryAttemptCount,
          breakMinutes: truth.breakMinutes,
          completedAtLabel: truth.scheduledEndLabel,
          completion: truth.completion ?? null,
          snoozeChoices: settings.allowedSnoozeMinutes,
        }),
      );
    }
    return out;
  }

  private stateOf(reminder: ReminderRow, message: string) {
    return {
      message,
      reminder: {
        id: reminder.id,
        presentationKey: presentationKey(reminder),
        type: reminder.type,
        status: reminder.status,
        snoozeCount: reminder.snoozeCount,
        snoozesRemaining: snoozesRemaining(reminder),
        ringAttempt: reminder.ringAttempt,
        ringsRemaining: ringsRemaining(reminder),
        dueAt: reminder.dueAt,
        action: reminder.action,
      },
    };
  }

  private audit(
    actorId: string,
    reminderId: string,
    action: string,
    metadata: Record<string, any>,
  ) {
    this.eventLogger
      .log({
        actorId,
        entityType: 'WorkdayReminder',
        entityId: reminderId,
        action,
        metadata,
      })
      .catch(() => {});
  }
}
