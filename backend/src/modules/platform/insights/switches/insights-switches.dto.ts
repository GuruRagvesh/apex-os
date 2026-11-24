import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsString, Length } from 'class-validator';
import { DASHBOARD_KEYS, type DashboardKey } from '../insights-dashboards';

export const REASON_MIN = 3;
export const REASON_MAX = 500;

/** PATCH /insights/switches/:dashboard: one of the ten keys, exactly as written. */
export class SwitchParamDto {
  @IsIn(DASHBOARD_KEYS)
  dashboard!: DashboardKey;
}

/** The body: a real boolean and a reason (trimmed, 3–500 characters). Any other field is refused by the global pipe (forbidNonWhitelisted). */
export class SetSwitchDto {
  @IsBoolean()
  enabled!: boolean;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(REASON_MIN, REASON_MAX)
  reason!: string;
}
