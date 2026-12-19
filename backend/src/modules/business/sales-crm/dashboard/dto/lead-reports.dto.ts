import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { ACTIVITY_KINDS, DUPLICATE_FIELDS, LEAD_DATA_FIELD_KEYS, REPORT_DATE_PRESETS } from '../lead-reports-rules';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A CRM id, or `none` (no owner / owner not recorded). */
const PERSON = /^([A-Za-z0-9_-]{1,64}|none)$/;

export class ReportDateDto {
  @IsOptional() @IsIn(REPORT_DATE_PRESETS as unknown as string[]) preset?: string;
  @IsOptional() @Matches(DAY) date?: string;
  @IsOptional() @Matches(DAY) from?: string;
  @IsOptional() @Matches(DAY) to?: string;
}

/**
 * The filters of the six lead reports (2026-12-08). Every list is a multi-selection: absent or empty means "all". Each report reads
 * only the filters it offers; the service checks every person, stage and type again against the caller's evaluated scope.
 */
export class LeadReportFiltersDto {
  @IsOptional() @ValidateNested() @Type(() => ReportDateDto) created?: ReportDateDto;
  @IsOptional() @ValidateNested() @Type(() => ReportDateDto) activity?: ReportDateDto;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @Matches(PERSON, { each: true }) personIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @Matches(PERSON, { each: true }) ownerIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(50, { each: true }) stages?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(300) @IsString({ each: true }) @MaxLength(150, { each: true }) activityTypes?: string[];
  /** Activity Report: the previous names under "Other" in Activity Type (owner 2026-12-19). */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsIn(ACTIVITY_KINDS as unknown as string[], { each: true }) activityKinds?: string[];
  /** Lead Stage Change Report: the stage range From → To (several ticks: the lowest From, the highest To). */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(50, { each: true }) stageFrom?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(50, { each: true }) stageTo?: string[];
  /** Leads with Incomplete Information: the data fields that count as missing (none = all). */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsIn(LEAD_DATA_FIELD_KEYS as unknown as string[], { each: true }) dataFields?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(300) @IsString({ each: true }) @MaxLength(100, { each: true }) sources?: string[];
  @IsOptional() @IsString() @MaxLength(150) leadName?: string;
  @IsOptional() @IsIn(['not-contacted', 'contacted', 'all']) status?: 'not-contacted' | 'contacted' | 'all';
  @IsOptional() @IsIn(['asc', 'desc']) sort?: 'asc' | 'desc';
  @IsOptional() @IsIn(['person', 'stage']) view?: 'person' | 'stage';
  /** Contact Report: First Contact or Last Contact. */
  @IsOptional() @IsIn(['first', 'last']) contact?: 'first' | 'last';
  @IsOptional() @IsIn(DUPLICATE_FIELDS as unknown as string[]) field?: (typeof DUPLICATE_FIELDS)[number];
}

export class LeadReportBuildDto extends LeadReportFiltersDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) offset?: number;
}

/** The clicked count: the report's filters, the row and the metric. */
export class LeadReportRecordsDto {
  @ValidateNested() @Type(() => LeadReportFiltersDto) filters!: LeadReportFiltersDto;
  @IsString() @MaxLength(40) metric!: string;
  /** The clicked row: a person id or `none`, a stage, a source key, or a duplicate key. */
  @IsOptional() @IsString() @MaxLength(500) row?: string;
  /** A second key (Lead Source: the stage of a stage/count pair). */
  @IsOptional() @IsString() @MaxLength(50) stage?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) offset?: number;
}

export class DuplicateGroupDto {
  @IsIn(DUPLICATE_FIELDS as unknown as string[]) field!: (typeof DUPLICATE_FIELDS)[number];
  @IsString() @MaxLength(500) key!: string;
}

export class DuplicateMergeDto extends DuplicateGroupDto {
  @Matches(/^[A-Za-z0-9_-]{1,64}$/) survivorId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @Matches(/^[A-Za-z0-9_-]{1,64}$/, { each: true }) mergeIds!: string[];
}

export class DuplicateDeleteDto extends DuplicateGroupDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @Matches(/^[A-Za-z0-9_-]{1,64}$/, { each: true }) leadIds!: string[];
}
