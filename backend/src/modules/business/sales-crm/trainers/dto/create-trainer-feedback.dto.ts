import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';

const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);

/**
 * Ported from the standalone CRM (`CreateTrainerFeedbackDto`; its UUID check becomes the Apex record-id check). When
 * a requirement is named, the service asks the read port whether the caller may view it.
 */
export class CreateTrainerFeedbackDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(10000) comment?: string;
  @IsOptional() @IsCrmId() requirementId?: string;
}
