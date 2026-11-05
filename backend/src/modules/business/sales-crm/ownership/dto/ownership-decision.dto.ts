import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';

// Ported from the standalone CRM (backend/src/leads/dto/ownership-decision.dto.ts).
export class OwnershipDecisionDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MaxLength(1000)
  comment?: string;
}

export const OWNERSHIP_STATUS_FILTERS = ['PENDING', 'APPROVED', 'REJECTED'] as const;

/** Optional filters for the request list. */
export class OwnershipRequestListQueryDto {
  @IsOptional() @IsIn(OWNERSHIP_STATUS_FILTERS) status?: (typeof OWNERSHIP_STATUS_FILTERS)[number];
  @IsOptional() @IsCrmId() leadId?: string;
}
