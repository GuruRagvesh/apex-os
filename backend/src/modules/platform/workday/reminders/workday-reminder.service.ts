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
  nextDueAt,
  outcomeFor,
  presentationKey,
  snoozesRemaining,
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
  | { ok: true; breakMinutes?: number; scheduledEndLabel?: string }
  | { ok: false; failure: TruthFailure };

@Injectable()
export class WorkdayReminderService {
  private readonly logger = new Logger('WorkdayReminders');

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: WorkdayReminderSettingsService,
    private readonly eventLogger: EventLoggerService,
    private readonly tva: TVAService,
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
          // Snapshotted: HR lowering the company limit mid-break must not
          // change the deal this reminder started with.
          maxSnoozes: settings.maximumSnoozes,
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
   * One end-of-day reminder per workday, created when the workday starts.
   *
   * NO SCHEDULED END, NO REMINDER. Flexible roles have no cutoff to remind
   * anybody about, and inventing one — six-thirty because that is when most
   * people leave — would be the system asserting a fact about somebody's day
   * that nobody configured.
   */
  async scheduleWorkdayEndReminder(input: {
    userId: string;
    workSessionId: string;
    businessDate: string;
    now: Date;
    /** Overrides the policy lookup. Tests pass it; production does not. */
    endHhmm?: string | null;
  }): Promise<ReminderRow | null> {
    const settings = await this.settings.companySettings();
    if (!settings.enabled || !settings.workdayEndRemindersEnabled) return null;

    const endHhmm =
      input.endHhmm !== undefined
        ? input.endHhmm
        : await this.settings.resolveScheduledEndFor(input.userId);
    if (!endHhmm) return null;

    const dueAt = this.tva.companyInstantAt(input.businessDate, endHhmm);
    if (!dueAt) return null;

    // Somebody starting work after their own cutoff would otherwise be told
    // their workday is over the instant they begin it.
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
          maxSnoozes: settings.maximumSnoozes,
          soundKey,
        },
      });
      this.audit(input.userId, created.id, REMINDER_EVENTS.SCHEDULED, {
        type: 'WORKDAY_END',
        dueAt: dueAt.toISOString(),
        scheduledEnd: endHhmm,
      });
      return created;
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
      return null;
    }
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
  }): Promise<boolean> {
    const data = input.handedOff
      ? {
          status: 'SENT',
          lastSentAt: input.now,
          ...(input.hadFirstSend ? {} : { firstSentAt: input.now }),
          deliveryClaimId: null,
          deliveryClaimedAt: null,
        }
      : {
          // Back into the queue. The next pass re-checks truth and tries again.
          status: 'SCHEDULED',
          deliveryClaimId: null,
          deliveryClaimedAt: null,
        };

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
          soundKey: reminder.soundKey,
          dueAt: reminder.dueAt,
          deliveryAttemptCount: reminder.deliveryAttemptCount,
          breakMinutes: truth.breakMinutes,
          scheduledEndLabel: truth.scheduledEndLabel,
          snoozeMinutes: settings.snoozeMinutes,
        });

        const handedOff = await this.attemptDelivery(reminder.userId, presentation);
        const wrote = await this.completeDelivery({
          reminderId: reminder.id,
          claimId,
          handedOff,
          hadFirstSend: reminder.firstSentAt !== null,
          now,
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
  async snooze(userId: string, reminderId: string) {
    const reminder = await this.ownedReminder(userId, reminderId);
    if (isTerminal(reminder.status as any)) {
      return this.stateOf(reminder, 'This reminder is already finished with.');
    }
    if (!maySnooze(reminder)) {
      throw new BadRequestException(
        `You have used all ${reminder.maxSnoozes} snoozes for this reminder.`,
      );
    }

    const settings = await this.settings.companySettings();
    const now = this.tva.now();
    const due = nextDueAt(now, settings.snoozeMinutes);

    const res = await this.table.updateMany({
      where: { id: reminder.id, userId, snoozeCount: reminder.snoozeCount },
      data: {
        status: 'SNOOZED',
        snoozeCount: reminder.snoozeCount + 1,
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
      dueAt: due.toISOString(),
    });

    const updated = await this.ownedReminder(userId, reminderId);
    return this.stateOf(updated, `Reminder snoozed for ${settings.snoozeMinutes} minutes.`);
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
          soundKey: reminder.soundKey,
          dueAt: reminder.dueAt,
          deliveryAttemptCount: reminder.deliveryAttemptCount,
          breakMinutes: truth.breakMinutes,
          scheduledEndLabel: truth.scheduledEndLabel,
          snoozeMinutes: settings.snoozeMinutes,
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
