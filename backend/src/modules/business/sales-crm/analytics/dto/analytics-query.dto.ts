import { Transform } from 'class-transformer';
import { IsArray, IsDateString, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { ANALYTICS_STAGES } from '../analytics.constants';
import { DRILLDOWN_KINDS } from '../analytics-lifecycle';

function stringArray(value: unknown): string[] | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const values = Array.isArray(value) ? value : [value];
  return values
    .filter((item): item is string => typeof item === 'string')
    .flatMap((item) => item.split(','))
    .map((item) => item.trim())
    .filter(Boolean);
}

/** The filters of every Analytics view. Ids are Apex record ids (not UUIDs); a plain date means that local calendar day. */
export class AnalyticsQueryDto {
  @IsDateString() from!: string;
  @IsDateString() to!: string;
  @IsOptional() @IsCrmId() ownerId?: string;
  @IsOptional() @IsCrmId() departmentId?: string;
  @IsOptional() @IsString() @MaxLength(100) leadSource?: string;
  @IsOptional() @IsCrmId() employeeId?: string;
  @IsOptional() @Transform(({ value }) => stringArray(value)) @IsArray() @IsIn(ANALYTICS_STAGES as unknown as string[], { each: true }) stages?: string[];
}

export class AnalyticsDrilldownQueryDto extends AnalyticsQueryDto {
  @IsIn(DRILLDOWN_KINDS as unknown as string[]) kind!: (typeof DRILLDOWN_KINDS)[number];
  @IsOptional() @IsString() @MaxLength(200) key?: string;
}
