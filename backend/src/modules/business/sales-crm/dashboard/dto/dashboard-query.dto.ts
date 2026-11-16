import { IsIn, IsOptional } from 'class-validator';
import { DASHBOARD_MODES, DASHBOARD_RANGES, DashboardMode, DashboardRange } from '../dashboard.constants';

/**
 * `GET /sales-crm/dashboard/*`. `mode=personal` is the person's own leads; `mode=team` is the person's effective Sales CRM
 * scope (the source called it "team"; for a person whose scope is their own records it is the same as personal). Unknown
 * fields are rejected by the application's validation pipe.
 */
export class DashboardQueryDto {
  @IsOptional() @IsIn(DASHBOARD_MODES) mode: DashboardMode = 'personal';
  @IsOptional() @IsIn(DASHBOARD_RANGES) dateRange: DashboardRange = 'all';
}
