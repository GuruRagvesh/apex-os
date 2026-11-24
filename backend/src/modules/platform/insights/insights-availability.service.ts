import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { AttendanceProcessingService } from '../attendance/processing/attendance-processing.service';
import type { ProcessingInfo } from './attendance/attendance-insights.types';
import { DASHBOARD_KEYS, type DashboardKey, mayRead } from './insights-dashboards';

/** AppSetting key that holds one on/off flag per dashboard. Defaults (SettingsService DEFAULTS): all false. */
export const INSIGHTS_SETTING_KEY = 'insights';

/**
 * The switches and the attendance processing-mode check. Both are reads:
 *  - switches: SettingsService.get('insights')[dashboard] === true;
 *  - processing: AttendanceProcessingService.mode(), the one authoritative
 *    reading of the attendance_v2 flags. It reads settings only.
 */
@Injectable()
export class InsightsAvailabilityService {
  constructor(
    private readonly settings: SettingsService,
    private readonly processingMode: AttendanceProcessingService,
  ) {}

  async switches(): Promise<Record<DashboardKey, boolean>> {
    const value = (await this.settings.get(INSIGHTS_SETTING_KEY)) ?? {};
    return Object.fromEntries(DASHBOARD_KEYS.map((key) => [key, value?.[key] === true])) as Record<DashboardKey, boolean>;
  }

  async isOn(dashboard: DashboardKey): Promise<boolean> {
    return (await this.switches())[dashboard];
  }

  /** Off means the page does not exist (404). On but not for this reader means 403. */
  async assertAvailable(dashboard: DashboardKey, user: any): Promise<void> {
    if (!(await this.isOn(dashboard))) throw new NotFoundException('Not available yet');
    if (!mayRead(user, dashboard)) throw new ForbiddenException('This page is not available for your role.');
  }

  async processing(): Promise<ProcessingInfo> {
    const state = await this.processingMode.mode();
    return { mode: state.mode, official: state.mode === 'OFFICIAL' };
  }
}
