import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { ANALYTICS_STAGES } from '../../analytics/analytics.constants';
import { DASHBOARD_PERIODS, GROUP_BY } from '../dashboard-sections';

/**
 * `GET /sales-crm/dashboard/sections/:section` and `/export/:section`. Every key except `groupBy` is a main filter, which only people
 * with the filter bar may send (see `MAIN_FILTER_KEYS`). Unknown keys are rejected by the application's validation pipe.
 *
 * What the Person filter means depends on the metric (it is never one rule for everything):
 *   - lead counts, stages, funnel, sources, companies, data health and pipeline: the lead OWNER;
 *   - new leads / Leads Added: the lead's CREATOR;
 *   - stage changes, calls, meetings, engagements and information added: the person who DID the activity;
 *   - follow-ups: their creator (the canonical assignee); requirements: their owner, else their creator;
 *   - won revenue: the person who won the deal.
 */
export class DashboardSectionQueryDto {
  @IsOptional() @IsCrmId() departmentId?: string;
  @IsOptional() @IsCrmId() personId?: string;
  @IsOptional() @IsString() @MaxLength(200) companyKey?: string;
  @IsOptional() @IsIn(ANALYTICS_STAGES as unknown as string[]) stage?: string;
  @IsOptional() @IsString() @MaxLength(100) source?: string;
  @IsOptional() @IsString() @MaxLength(800) @Matches(/^\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}(,\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2})*$/) ranges?: string;
  @IsOptional() @IsIn(DASHBOARD_PERIODS as unknown as string[]) period?: string;
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  /** The local By Day / By Week / By Month control. Allowed for everyone: it only changes chart grouping. */
  @IsOptional() @IsIn(GROUP_BY as unknown as string[]) groupBy?: 'day' | 'week' | 'month';
}

export class DashboardExportQueryDto extends DashboardSectionQueryDto {
  /** PDF (drawn in the browser from this payload) or CSV (written here). JSON and Excel are not offered (approved 2026-11-26). */
  @IsOptional() @IsIn(['pdf', 'csv']) format?: 'pdf' | 'csv';
}

/** A Dashboard record list: the section filters plus, for Stage Movement, the two stages of the clicked cell. */
export class DashboardDrilldownQueryDto extends DashboardSectionQueryDto {
  @IsOptional() @IsIn(ANALYTICS_STAGES as unknown as string[]) previousStage?: string;
  @IsOptional() @IsIn(ANALYTICS_STAGES as unknown as string[]) newStage?: string;
}

/**
 * A page of one Today's Action Board category (the View all list). Only the board's own filters: Person and Company /
 * Lead (validated against the caller's scope like every Dashboard filter); `cursor` is the opaque value the previous page returned.
 */
export class DashboardActionListQueryDto {
  @IsOptional() @IsCrmId() departmentId?: string;
  @IsOptional() @IsCrmId() personId?: string;
  @IsOptional() @IsString() @MaxLength(200) companyKey?: string;
  @IsOptional() @IsString() @MaxLength(300) cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}
