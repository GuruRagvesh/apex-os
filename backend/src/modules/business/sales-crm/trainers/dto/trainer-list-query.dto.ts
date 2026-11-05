import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { TRAINER_AVAILABILITIES, TRAINER_LIST_MAX_PAGE_SIZE } from '../trainers.constants';

/**
 * Query for GET /sales-crm/trainers. Search covers name, e-mail and phone (every word must match one of them).
 * There is no sort by rate: ordering by a hidden value would reveal it.
 */
export class TrainerListQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(TRAINER_LIST_MAX_PAGE_SIZE) pageSize: number = 25;
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsString() @MaxLength(200) technology?: string;
  @IsOptional() @IsIn(TRAINER_AVAILABILITIES) availability?: string;
  @IsOptional() @IsIn(['name', 'createdAt', 'experienceYears']) sortBy: 'name' | 'createdAt' | 'experienceYears' = 'name';
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection: 'asc' | 'desc' = 'asc';
}
