import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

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

  /** Workday attention view: page of the auto-closed list, from 1. */
  @IsOptional()
  @Matches(/^[1-9]\d{0,3}$/, { message: 'page must be a whole number from 1' })
  page?: string;
}
