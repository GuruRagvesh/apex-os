import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { WorkdayReminderService } from './workday-reminder.service';

/**
 * The clock, and nothing else.
 *
 * There is no business logic in this file on purpose. Everything about WHAT
 * happens on a tick — reclaim before claim, truth before delivery, the master
 * switch — lives in the domain service, where it can be tested by calling one
 * method with a fixed Date instead of by waiting a minute for a cron.
 *
 * The only thing this class knows that the service does not is that it might be
 * asked to run again before the last run finished.
 */
@Injectable()
export class WorkdayReminderSchedulerService {
  private readonly logger = new Logger('WorkdayReminderScheduler');
  private running = false;

  constructor(private readonly reminders: WorkdayReminderService) {}

  @Cron('* * * * *', { name: 'workday-reminders' })
  async tick() {
    // Overlap is already SAFE -- FOR UPDATE SKIP LOCKED means a second pass
    // takes a disjoint set. This guard is not for correctness; it stops a slow
    // minute from stacking passes on top of each other until the pool is gone.
    if (this.running) {
      this.logger.warn('[reminders] previous pass still running; skipping this tick');
      return;
    }
    this.running = true;
    try {
      const result = await this.reminders.runDueReminders();
      if (result.claimed > 0 || result.reclaimed > 0) {
        this.logger.log(
          `[reminders] claimed=${result.claimed} delivered=${result.delivered} ` +
            `resolved=${result.resolved} failed=${result.failed} reclaimed=${result.reclaimed}`,
        );
      }
    } catch (err: any) {
      // A cron that throws is a cron that silently stops in some runtimes.
      // Swallow, log, and let the next minute try again.
      this.logger.error(`[reminders] pass failed: ${err?.message}`);
    } finally {
      this.running = false;
    }
  }
}
