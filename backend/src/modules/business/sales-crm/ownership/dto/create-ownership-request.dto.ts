import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';

// Ported from the standalone CRM (backend/src/leads/dto/create-ownership-request.dto.ts);
// @IsUUID becomes @IsCrmId because Apex ids are cuids.
export class CreateOwnershipRequestDto {
  @IsCrmId() newOwnerId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(1) @MaxLength(1000)
  reason!: string;
}
