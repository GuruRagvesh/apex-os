import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { LEAD_PRIORITIES, LEAD_STAGES } from '../lead.constants';
import { IsCrmId } from './crm-id.decorator';

/**
 * Query for GET /sales-crm/leads. Filters keep the Apex names the existing
 * filter builder understands (leadStage, leadSource, priority, ownerId,
 * departmentId, dateFrom, dateTo, search). `page` / `pageSize` switch the
 * response to the paged envelope (D09-1); without them the legacy array is
 * returned.
 */
export class LeadListQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsCrmId() ownerId?: string;
  @IsOptional() @IsCrmId() departmentId?: string;
  @IsOptional() @IsIn(LEAD_STAGES) leadStage?: string;
  @IsOptional() @IsString() leadSource?: string;
  @IsOptional() @IsIn(LEAD_PRIORITIES) priority?: string;
  @IsOptional() @IsDateString() dateFrom?: string;
  @IsOptional() @IsDateString() dateTo?: string;
  @IsOptional() @IsIn(['personal', 'team']) scope?: 'personal' | 'team';
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true || value === '1' || value === 1) @IsBoolean() overdueOnly?: boolean;
  @IsOptional() @IsIn(['createdAt', 'createdDate', 'lastActivityAt', 'lastActivityDate', 'leadScore', 'score']) sortBy?: string;
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection?: 'asc' | 'desc';
}
