import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { ALL_AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit-catalogue';

const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);

export const AUDIT_SOURCES = ['all', 'apex', 'legacy'] as const;
export type AuditSourceFilter = (typeof AUDIT_SOURCES)[number];

/** Filters and keyset paging for the merged audit list (route 17). The date range (at most 366 days) is checked in the service. */
export class AuditQueryDto {
  @IsOptional() @Transform(blankToUndefined) @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @Transform(blankToUndefined) @IsISO8601({ strict: true }) to?: string;
  @IsOptional() @Transform(blankToUndefined) @IsCrmId() actorId?: string;
  @IsOptional() @Transform(blankToUndefined) @IsIn(ALL_AUDIT_ACTIONS) action?: string;
  @IsOptional() @Transform(blankToUndefined) @IsIn(AUDIT_ENTITY_TYPES) entityType?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(100) @Matches(/^[A-Za-z0-9_.:-]+$/, { message: 'entityId must be a record id' }) entityId?: string;
  @IsOptional() @IsIn(AUDIT_SOURCES as unknown as string[]) source: AuditSourceFilter = 'all';
  @IsOptional() @IsString() @MaxLength(400) @Matches(/^[A-Za-z0-9_-]+$/, { message: 'cursor is not valid' }) cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 50;
}

/** `apex.<id>` or `legacy.<id>`. */
export class AuditRecordParamDto {
  @IsString() @MaxLength(80) @Matches(/^(apex|legacy)\.[A-Za-z0-9_-]{1,64}$/, { message: 'recordId must be apex.<id> or legacy.<id>' })
  recordId!: string;
}
