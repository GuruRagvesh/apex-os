import { CronTime } from 'cron';
import { COMPANY_CRON_TIMEZONE } from '../../src/common/constants/company-time.constants';
import { SchedulerService } from '../../src/modules/platform/scheduler/scheduler.service';

describe('SchedulerService company-time schedules', () => {
  it.each([
    ['checkScheduledTickets', '2026-11-25T03:00:00Z', '2026-11-25T03:30:00.000Z'],
    ['checkScheduledTickets', '2026-11-25T12:00:00Z', '2026-11-25T12:30:00.000Z'],
    ['autoLogoutInactive', '2026-11-25T03:00:00Z', '2026-11-25T03:30:00.000Z'],
    ['autoLogoutInactive', '2026-11-25T14:00:00Z', '2026-11-25T14:30:00.000Z'],
  ] as const)('%s runs at the intended India-time hour after %s on a UTC host', (name, start, expected) => {
    const metadata = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', SchedulerService.prototype[name]);
    expect(metadata.timeZone).toBe(COMPANY_CRON_TIMEZONE);

    const run = new CronTime(metadata.cronTime, metadata.timeZone)
      .getNextDateFrom(new Date(start), metadata.timeZone ?? 'UTC');

    expect(run.toUTC().toISO()).toBe(expected);
  });
});
