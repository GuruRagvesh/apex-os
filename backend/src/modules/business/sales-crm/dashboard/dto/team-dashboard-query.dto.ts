import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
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
  @IsOptional() @IsCrmId() personId?: string;
  @IsOptional() @IsIn(ANALYTICS_STAGES as unknown as string[]) stage?: string;
  @IsOptional() @IsString() @MaxLength(100) source?: string;
}

/** A panel popup: the panel's filters plus the clicked row (a person, `unassigned`, or a stage). */
export class TeamRecordsQueryDto extends TeamFilterQueryDto {
  @IsOptional() @Matches(/^([A-Za-z0-9_-]{1,64}|unassigned)$/) subjectId?: string;
  @IsOptional() @IsIn(ANALYTICS_STAGES as unknown as string[]) subjectStage?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000) offset?: number;
}

/** A report: the shared filters plus the follow-up date basis and the record page. */
export class ReportQueryDto extends TeamFilterQueryDto {
  @IsOptional() @IsIn(['scheduled', 'completed', 'overdue']) basis?: 'scheduled' | 'completed' | 'overdue';
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000) offset?: number;
}
