import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { SettingsService } from '../../settings/settings.service';
import { resolvePolicyCutoffForUser } from '../workday.policy.helper';
import {
  DEFAULT_REMINDER_SETTINGS,
  REMINDER_SETTINGS_KEY,
  REMINDER_SOUNDS,
  SETTINGS_BOUNDS,
  SYSTEM_DEFAULT_SOUND,
  readReminderSettings,
  resolveSoundKey,
  validateReminderSettings,
  type WorkdayReminderSettings,
} from './workday-reminder.types';

/**
 * Company reminder settings, and the employee sound override.
 *
 * WHY THIS LIVES IN WORKDAY AND NOT IN ATTENDANCE
 *
 * The screen HR uses will sit in the attendance control centre, because that is
 * where HR already goes. The OWNER is Workday, because a break alarm is a
 * workday concern and must never become an attendance input. Putting the store
 * here keeps the dependency pointing the way the responsibility does: the
 * settings screen may read this, and nothing in attendance may write it.
 *
 * ONE WRITER PER VALUE, AGAIN
 *
 * The employee's own sound choice is READ here and written nowhere here. It
 * lives in the existing per-user preferences blob, which already has an owner
 * and an endpoint; a second writer merging into the same JSON row would
 * eventually drop somebody's unrelated preference during a read-merge-write
 * race, to save one screen a single API call.
 */
@Injectable()
export class WorkdayReminderSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly accessPolicy: AccessPolicyService,
  ) {}

  /** The company settings, always usable — see readReminderSettings. */
  async companySettings(): Promise<WorkdayReminderSettings> {
    const raw = await this.settings.get(REMINDER_SETTINGS_KEY);
    return readReminderSettings(raw);
  }

  /**
   * The sound for one employee, resolved at SCHEDULE time and then snapshotted.
   *
   * Resolved once rather than at delivery so that changing a preference midway
   * through a break does not change an alarm that is already scheduled. The
   * next one gets the new choice; this one keeps the deal it started with, for
   * the same reason maxSnoozes is snapshotted.
   */
  async resolveSoundFor(userId: string): Promise<string> {
    const [company, prefs] = await Promise.all([
      this.companySettings(),
      this.employeePreferences(userId),
    ]);
    return resolveSoundKey(prefs?.workdayReminderSound, company.defaultSoundKey);
  }

  /**
   * When this employee's workday is scheduled to end, as "HH:mm", or null.
   *
   * READS THE EXISTING workday_policy AND THE EXISTING HELPER. There is no
   * second definition of a shift cutoff here: this subsystem is asking the
   * question the auto-close scheduler already asks, and a private answer would
   * eventually disagree with the one that actually closes people's days.
   *
   * Null for flexible roles, and null is respected. Managers have no configured
   * cutoff, and picking one so the reminder has something to fire at would be
   * the system inventing a fact about somebody's workday.
   */
  async resolveScheduledEndFor(userId: string): Promise<string | null> {
    const [policy, user] = await Promise.all([
      this.settings.get('workday_policy'),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, role: { select: { name: true } } },
      }),
    ]);
    if (!user) return null;
    return resolvePolicyCutoffForUser(user, policy);
  }

  private async employeePreferences(userId: string): Promise<any> {
    try {
      const row = await this.prisma.appSetting.findUnique({
        where: { key: `user-prefs-${userId}` },
      });
      return row ? (row.value as any) : {};
    } catch {
      // A preference is a nicety; an alarm is not. Falling back to the company
      // default is always better than failing to schedule the reminder at all.
      return {};
    }
  }

  // ── HR surface ────────────────────────────────────────────────────────────

  private assertMayAdminister(actor: any) {
    if (!this.accessPolicy.isHrOrAdmin(actor)) {
      throw new ForbiddenException(
        'Workday reminder settings are managed by HR and administrators.',
      );
    }
  }

  async describe(actor: any) {
    this.assertMayAdminister(actor);
    const value = await this.companySettings();
    return {
      settings: value,
      defaults: DEFAULT_REMINDER_SETTINGS,
      bounds: SETTINGS_BOUNDS,
      sounds: REMINDER_SOUNDS,
      systemDefaultSound: SYSTEM_DEFAULT_SOUND,
      note:
        'Reminders are notifications only. They do not affect attendance, ' +
        'presence, or the permitted break allowance, and a snooze grants no ' +
        'additional break time.',
    };
  }

  /**
   * A partial update, validated in full before anything is written.
   *
   * The merge is over the CURRENT stored value rather than over defaults, so
   * changing one field does not silently reset the other five back to what the
   * code shipped with.
   */
  async update(actor: any, patch: any): Promise<WorkdayReminderSettings> {
    this.assertMayAdminister(actor);

    const current = await this.companySettings();
    const merged = { ...current, ...(patch && typeof patch === 'object' ? patch : {}) };
    const result = validateReminderSettings(merged);
    if (!result.ok) throw new BadRequestException(result.errors);

    await this.settings.set(REMINDER_SETTINGS_KEY, result.value, actor?.id ?? actor?.sub);
    return result.value;
  }
}
