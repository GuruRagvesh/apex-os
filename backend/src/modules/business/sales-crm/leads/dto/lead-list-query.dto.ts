import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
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
  /** A funnel group: several exact stages, comma separated (`leadStages=Level 3,Level 3(A)`). Ignored when leadStage is set. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.split(',').map((stage) => stage.trim()).filter(Boolean) : value))
  @IsArray() @ArrayMaxSize(LEAD_STAGES.length) @IsIn(LEAD_STAGES, { each: true })
  leadStages?: string[];
  /** One lead (the Leads page "needs attention" alert). */
  @IsOptional() @IsCrmId() leadId?: string;
  /** The Leads page date filter: leads with any activity on these Asia/Kolkata days, "from..to" or one day, several separated by ";". */
  @IsOptional() @MaxLength(700) @Matches(/^\d{4}-\d{2}-\d{2}(\.\.\d{4}-\d{2}-\d{2})?(;\d{4}-\d{2}-\d{2}(\.\.\d{4}-\d{2}-\d{2})?)*$/, { message: 'activityDates must be YYYY-MM-DD..YYYY-MM-DD' }) activityDates?: string;
  /** Leads handed over (`transferred`) or given (`received`) to the chosen owners, else the caller (administrators: everyone). */
  @IsOptional() @IsIn(['transferred', 'received']) transfer?: 'transferred' | 'received';
  /** Created on one Asia/Kolkata calendar day, YYYY-MM-DD. */
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'createdOn must be YYYY-MM-DD' }) createdOn?: string;
  @IsOptional() @IsString() leadSource?: string;
  /** Several owners (the Leads page Owner multi-select), comma separated. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.split(',').map((id) => id.trim()).filter(Boolean) : value))
  @IsArray() @ArrayMaxSize(200) @Matches(/^[A-Za-z0-9_-]{1,64}$/, { each: true })
  ownerIds?: string[];
  /** Several exact sources (the Leads page Source multi-select), a JSON array (a stored source may itself hold commas). */
  @IsOptional()
  @Transform(({ value }) => { if (typeof value !== 'string') return value; try { return JSON.parse(value); } catch { return [value]; } })
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true })
  leadSources?: string[];
  @IsOptional() @IsIn(LEAD_PRIORITIES) priority?: string;
  @IsOptional() @IsDateString() dateFrom?: string;
  @IsOptional() @IsDateString() dateTo?: string;
  @IsOptional() @IsIn(['personal', 'team']) scope?: 'personal' | 'team';
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true || value === '1' || value === 1) @IsBoolean() overdueOnly?: boolean;
  /**
   * Team Dashboard drill-through (2026-12-07). `inScope`: only leads inside the caller's operational (record) scope, the set the team
   * Dashboard counts. `createdFrom` / `createdTo`: inclusive Asia/Kolkata calendar days of the New Leads card's resolved range.
   * `overdueFollowups`: leads with an overdue incomplete follow-up (`overdueFollowupLeadCondition`), any owner in scope.
   */
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true || value === '1' || value === 1) @IsBoolean() inScope?: boolean;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'createdFrom must be YYYY-MM-DD' }) createdFrom?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'createdTo must be YYYY-MM-DD' }) createdTo?: string;
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true || value === '1' || value === 1) @IsBoolean() overdueFollowups?: boolean;
  @IsOptional() @IsIn(['active', 'pendingFollowups', 'qualified', 'noTask']) kpi?: 'active' | 'pendingFollowups' | 'qualified' | 'noTask';
  @IsOptional() @IsIn(['createdAt', 'createdDate', 'lastActivityAt', 'lastActivityDate', 'leadScore', 'score']) sortBy?: string;
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection?: 'asc' | 'desc';
}
