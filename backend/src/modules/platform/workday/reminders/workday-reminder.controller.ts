import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { WorkdayService } from '../workday.service';
import { WorkdayReminderService } from './workday-reminder.service';
import { WorkdayReminderSettingsService } from './workday-reminder-settings.service';
import { REMINDER_SOUNDS, SYSTEM_DEFAULT_SOUND } from './workday-reminder.types';

/**
 * The reminder action API.
 *
 * WHY THIS CONTROLLER IS REGISTERED BY WorkdayModule
 *
 * It needs both services, and the dependency between them runs one way:
 * WorkdayService schedules reminders, so WorkdayReminderService must not know
 * WorkdayService exists. Declaring the controller in the module that already
 * owns WorkdayService and imports the reminder module gives it both without a
 * forwardRef, and keeps the domain dependency honest.
 *
 * The two actions that change the world -- resuming work, ending the day -- are
 * performed by WorkdayService and handed to the reminder service as a closure.
 * The reminder is only marked resolved after the real operation succeeds.
 */
@ApiTags('Workday Reminders')
@Controller('workday/reminders')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class WorkdayReminderController {
  constructor(
    private readonly reminders: WorkdayReminderService,
    private readonly settings: WorkdayReminderSettingsService,
    private readonly workday: WorkdayService,
  ) {}

  private idOf(user: any): string {
    return user?.id ?? user?.sub;
  }

  // ── Reads ─────────────────────────────────────────────────────────────────

  /**
   * What is currently owed to me.
   *
   * The reconnect path. An at-least-once socket that was disconnected when the
   * alarm fired delivered nothing at all, so the client asks on connect rather
   * than trusting that it was listening at the right second.
   */
  @Get('active')
  @ApiOperation({ summary: 'Reminders awaiting a response from me' })
  active(@CurrentUser() user: any) {
    return this.reminders.activeForUser(this.idOf(user));
  }

  /** The sound registry. Not sensitive, and the preference UI needs it. */
  @Get('sounds')
  @ApiOperation({ summary: 'Available reminder sounds' })
  sounds() {
    return { sounds: REMINDER_SOUNDS, systemDefault: SYSTEM_DEFAULT_SOUND };
  }

  @Get('settings')
  @ApiOperation({ summary: 'Company reminder settings (HR)' })
  describeSettings(@CurrentUser() user: any) {
    return this.settings.describe(user);
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Update company reminder settings (HR)' })
  updateSettings(@CurrentUser() user: any, @Body() body: any) {
    return this.settings.update(user, body);
  }

  // ── Actions ───────────────────────────────────────────────────────────────

  /**
   * Push a reminder forward by a duration the employee CHOSE.
   *
   * The body's minutes are a request, not an instruction: the service checks
   * them against the configured menu. Without that check this endpoint would
   * accept any number a caller cared to send, which turns a five-or-ten-minute
   * snooze into "postpone until whenever" -- a different feature, and one
   * nobody approved.
   */
  @Post(':id/snooze')
  @ApiOperation({ summary: 'Push a reminder forward. Grants no break time.' })
  snooze(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    return this.reminders.snooze(this.idOf(user), id, body?.minutes);
  }

  /** Silence it and stay on break. A different fact from resuming. */
  @Post(':id/stop-alarm')
  @ApiOperation({ summary: 'Stop the alarm and stay on break' })
  stopAlarm(@CurrentUser() user: any, @Param('id') id: string) {
    return this.reminders.stopAlarm(this.idOf(user), id);
  }

  /**
   * Resume work.
   *
   * endBreak, NOT resumeWork. resumeWork only bumps the session status and
   * leaves BreakLog.endAt open, which would leave the break running forever
   * while the employee believed they were back at work -- and the attendance
   * engine reads the break log, not the status.
   */
  @Post(':id/resume')
  @ApiOperation({ summary: 'End the break and resume work' })
  resume(@CurrentUser() user: any, @Param('id') id: string) {
    const userId = this.idOf(user);
    return this.reminders.resumeFromReminder(userId, id, () => this.workday.endBreak(userId));
  }

  @Post(':id/end-workday')
  @ApiOperation({ summary: 'End the workday from the reminder' })
  endWorkday(@CurrentUser() user: any, @Param('id') id: string) {
    const userId = this.idOf(user);
    return this.reminders.endWorkdayFromReminder(userId, id, () => this.workday.endWork(userId));
  }

  @Post(':id/dismiss')
  @ApiOperation({ summary: 'Acknowledge the end-of-day reminder without ending the day' })
  dismiss(@CurrentUser() user: any, @Param('id') id: string) {
    return this.reminders.dismissWorkdayEnd(this.idOf(user), id);
  }
}
