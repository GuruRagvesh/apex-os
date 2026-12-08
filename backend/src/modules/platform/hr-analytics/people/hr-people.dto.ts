import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { EmploymentBucket } from './hr-people.types';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const EMPLOYMENT_BUCKETS: EmploymentBucket[] = ['FULL_TIME', 'PROBATION', 'INTERN', 'SERVING_NOTICE', 'OTHER'];

/** GET /hr-analytics/people: every field only narrows. Missing dates = this financial year so far. */
export class PeopleQueryDto {
  @IsOptional()
  @Matches(MONTH, { message: 'from must be written yyyy-MM' })
  from?: string;

  @IsOptional()
  @Matches(MONTH, { message: 'to must be written yyyy-MM' })
  to?: string;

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

/** GET /hr-analytics/people/export.csv: the same filters plus which list. */
export class PeopleCsvQueryDto extends PeopleQueryDto {
  @IsOptional()
  @IsIn(['moving', 'everyone'])
  list?: 'moving' | 'everyone';
}
