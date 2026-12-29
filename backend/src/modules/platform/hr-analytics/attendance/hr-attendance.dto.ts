import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { EMPLOYMENT_BUCKETS } from '../people/hr-people.dto';
import type { EmploymentBucket } from '../people/hr-people.types';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The person filters every Attendance view shares. Every field only narrows. */
export class AttendanceFilterDto {
  /** A department id, or "none" for people with no department. */
  @IsOptional()
  @Matches(ID, { message: 'departmentId is not an id' })
  departmentId?: string;

  @IsOptional()
  @IsIn(EMPLOYMENT_BUCKETS)
  type?: EmploymentBucket;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  search?: string;
}

/** GET /hr-analytics/attendance. Missing dates = this financial year so far. */
export class AttendanceQueryDto extends AttendanceFilterDto {
  @IsOptional()
  @Matches(MONTH, { message: 'from must be written yyyy-MM' })
  from?: string;

  @IsOptional()
  @Matches(MONTH, { message: 'to must be written yyyy-MM' })
  to?: string;
}

/** GET /hr-analytics/attendance/daily (and its Excel download). Missing date = today. */
export class DailyQueryDto extends AttendanceFilterDto {
  @IsOptional()
  @Matches(DATE, { message: 'date must be written yyyy-MM-dd' })
  date?: string;

  /** "true": only the people who have left. Missing: only the people who work here. */
  @IsOptional()
  @IsIn(['true', 'false'])
  left?: 'true' | 'false';
}

/** GET /hr-analytics/attendance/monthly. Missing month = this month. */
export class MonthlyQueryDto extends AttendanceFilterDto {
  @IsOptional()
  @Matches(MONTH, { message: 'month must be written yyyy-MM' })
  month?: string;

  /** "true": only the people who have left. Missing: only the people who work here. */
  @IsOptional()
  @IsIn(['true', 'false'])
  left?: 'true' | 'false';
}

/** GET /hr-analytics/attendance/monthly/export: the register's people, as the monthly report file. */
export class MonthlyExportQueryDto extends MonthlyQueryDto {
  @IsOptional()
  @IsIn(['xlsx', 'zip'])
  format?: 'xlsx' | 'zip';
}

const RANGES = /^\d{4}-\d{2}-\d{2}(\.\.\d{4}-\d{2}-\d{2})?(;\d{4}-\d{2}-\d{2}(\.\.\d{4}-\d{2}-\d{2})?){0,39}$/;

/** GET /hr-analytics/export: attendance and / or leave balances as files. Missing filters = this month, everyone in scope. */
export class ExportQueryDto {
  /** 'from..to;from..to', as the shared date filter writes it. */
  @IsOptional()
  @Matches(RANGES, { message: 'dateRanges must be written yyyy-MM-dd..yyyy-MM-dd' })
  dateRanges?: string;

  @IsOptional()
  @Matches(ID, { message: 'departmentId is not an id' })
  departmentId?: string;

  @IsOptional()
  @IsIn(EMPLOYMENT_BUCKETS)
  type?: EmploymentBucket;

  /** Comma separated ids; missing = everyone. */
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,64}(,[A-Za-z0-9_-]{1,64}){0,99}$/, { message: 'people must be up to 100 ids' })
  people?: string;

  @Matches(/^(attendance|leave)(,(attendance|leave))?$/, { message: 'data must be attendance, leave or both' })
  data!: string;

  @Matches(/^(xlsx|csv|json)(,(xlsx|csv|json)){0,2}$/, { message: 'format must be xlsx, csv or json' })
  format!: string;

  /** One .zip with every file. Needed when more than one file is asked for. */
  @IsOptional()
  @IsIn(['true', 'false'])
  zip?: string;
}

/** GET /hr-analytics/attendance/requests. */
export class RequestsQueryDto extends AttendanceFilterDto {
  @IsOptional()
  @IsIn(['p', 'a', 'r', 'all'])
  state?: 'p' | 'a' | 'r' | 'all';

  @IsOptional()
  @IsIn(['cor', 'lv', 'all'])
  kind?: 'cor' | 'lv' | 'all';

  @IsOptional()
  @IsIn(['all', '7', '30', '90'])
  within?: 'all' | '7' | '30' | '90';

  @IsOptional()
  @IsIn(['all', 'team'])
  people?: 'all' | 'team';
}
