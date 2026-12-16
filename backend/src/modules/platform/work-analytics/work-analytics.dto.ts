import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { GAP_KINDS } from './productivity/productivity-analytics.types';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * The one query of GET /work-analytics/:tab/:view and the people CSVs.
 * Every field only narrows. workType is a Tickets filter; Workday has none
 * and does not read it.
 */
export class WorkQueryDto {
  @IsOptional()
  @Matches(MONTH, { message: 'from must be written yyyy-MM' })
  from?: string;

  @IsOptional()
  @Matches(MONTH, { message: 'to must be written yyyy-MM' })
  to?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  departmentId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  workType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  /** Tickets: one person (a user id), inside the viewer's scope only (Team "Open work"). */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'personId must be a user id' })
  personId?: string;

  /** Productivity gaps view: one kind of recording gap ('all' or none = every kind). */
  @IsOptional()
  @IsIn(['all', ...GAP_KINDS])
  kind?: string;

  /** Workday attention view (auto-closed list) and Productivity gaps view: page, from 1. */
  @IsOptional()
  @Matches(/^[1-9]\d{0,3}$/, { message: 'page must be a whole number from 1' })
  page?: string;
}
