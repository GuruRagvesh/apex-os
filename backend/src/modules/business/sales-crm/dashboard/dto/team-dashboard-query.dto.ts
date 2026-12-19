import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { ANALYTICS_STAGES } from '../../analytics/analytics.constants';
import { DATE_PRESETS } from '../crm-date-presets';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The shared filter bar of the team Dashboard and the Analytics reports (2026-12-07): Date, Person, Stage, Source. Unknown keys are
 * refused by the application's validation pipe. Person is checked again against the caller's evaluated scope in the service.
 */
export class TeamFilterQueryDto {
  @IsOptional() @IsIn(DATE_PRESETS as unknown as string[]) datePreset?: string;
  /** "A particular date". */
  @IsOptional() @Matches(DAY) date?: string;
  /** Custom range, inclusive local days. */
  @IsOptional() @Matches(DAY) from?: string;
  @IsOptional() @Matches(DAY) to?: string;
  /** One or more people, comma separated (2026-12-09: the filters are multi-selects). Each is checked against the caller's scope. */
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{1,64}(,[A-Za-z0-9_-]{1,64}){0,199}$/) personId?: string;
  /** One or more stages, comma separated; each must be a known stage (checked in the service). */
  @IsOptional() @IsString() @MaxLength(1000) stage?: string;
  /** One or more sources, comma separated (a source label never holds a comma: stored lists are split on commas). */
  @IsOptional() @IsString() @MaxLength(2000) source?: string;
  /** Dashboard Activity Type (owner 2026-12-19), comma separated: Add Activity types, and `kind:` names from "Other". Checked in the service. */
  @IsOptional() @IsString() @MaxLength(1000) activityType?: string;
}

/** A panel popup: the panel's filters plus the clicked row (a person, `unassigned`, or a stage). */
export class TeamRecordsQueryDto extends TeamFilterQueryDto {
  @IsOptional() @Matches(/^([A-Za-z0-9_-]{1,64}|unassigned)$/) subjectId?: string;
  @IsOptional() @IsIn(ANALYTICS_STAGES as unknown as string[]) subjectStage?: string;
  /** The clicked column (owner 2026-12-19): Done or Planned calls, or the leads behind the stage changes / activities. Absent = every entry. */
  @IsOptional() @IsIn(['done', 'planned', 'leads']) measure?: 'done' | 'planned' | 'leads';
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000) offset?: number;
}

/** A report: the shared filters plus the follow-up date basis and the record page. */
export class ReportQueryDto extends TeamFilterQueryDto {
  @IsOptional() @IsIn(['scheduled', 'completed', 'overdue']) basis?: 'scheduled' | 'completed' | 'overdue';
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000) offset?: number;
}
