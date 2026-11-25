import { ForbiddenException, Injectable } from '@nestjs/common';
import { AttendanceProcessingService } from '../attendance/processing/attendance-processing.service';
import type { ProcessingInfo } from './attendance/attendance-insights.types';
import { type DashboardKey, mayRead } from './insights-dashboards';

/**
 * Who may open each insights dashboard, and the attendance processing mode.
 *
 * The dashboards are always on (owner decision, 24 Nov 2026: the per-dashboard
 * switches were removed). Access is decided only by the reader's role, here on
 * the server (insights-dashboards.ts DASHBOARDS); a reader who may not open a
 * dashboard gets 403. Both methods only read.
 */
@Injectable()
export class InsightsAccessService {
  constructor(private readonly processingMode: AttendanceProcessingService) {}

  /** 403 unless this reader's role may open the dashboard. */
  assertMayRead(dashboard: DashboardKey, user: any): void {
    if (!mayRead(user, dashboard)) throw new ForbiddenException('This page is not available for your role.');
  }

  /** The attendance processing mode (AttendanceProcessingService.mode(), which reads settings only). */
  async processing(): Promise<ProcessingInfo> {
    const state = await this.processingMode.mode();
    return { mode: state.mode, official: state.mode === 'OFFICIAL' };
  }
}
