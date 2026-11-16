import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsInt, Matches, Max, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsNumber, IsOptional, IsString, IsUrl, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { RequirementListQueryDto } from '../../requirements/dto/requirement.dto';
import { REQUIREMENT_DOCUMENT_TYPES } from '../../requirements/requirement.constants';

const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);

/** `POST /requirements/:id/transfer`: the key makes a retry one transfer (8-100 safe characters). */
export class TransferRequirementDto {
  @Matches(/^[A-Za-z0-9._:-]{8,100}$/, { message: 'transferIdempotencyKey must be 8-100 characters of letters, digits, dot, dash, underscore or colon' }) transferIdempotencyKey!: string;
}

/**
 * The text fields that travel with an uploaded file. `declaredSize` is the size the browser reported and must equal the bytes
 * received. `uploadRequestId` makes a retry one upload. There is deliberately no field for a folder, a storage key or a name
 * on the storage side: those are derived on the server.
 */
export class UploadRequirementDocumentDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsIn(REQUIREMENT_DOCUMENT_TYPES) category!: string;
  @Type(() => Number) @IsInt() @Min(0) declaredSize!: number;
  @IsOptional() @Matches(/^[A-Za-z0-9._:-]{8,100}$/, { message: 'uploadRequestId must be 8-100 characters of letters, digits, dot, dash, underscore or colon' }) uploadRequestId?: string;
}

/** A link to a purchase order or other requirement document stored elsewhere (no upload in this slice). */
export class RegisterRequirementDocumentDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsIn(REQUIREMENT_DOCUMENT_TYPES) category!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MinLength(1) @MaxLength(255) fileName!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) @MaxLength(1000) url!: string;
}

/** The sourcing queue views. `legacy` shows the requirements created before the migration (D12-6). */
export const SOURCING_QUEUE_VIEWS = ['all', 'unsourced', 'review', 'approved', 'delayed', 'legacy'] as const;

export class SourcingQueueQueryDto extends RequirementListQueryDto {
  @IsOptional() @IsIn(SOURCING_QUEUE_VIEWS) view: (typeof SOURCING_QUEUE_VIEWS)[number] = 'all';
}

/** `GET /requirements/sourcing-owners`: a bounded name search for the Fulfillment Owner picker. */
export class SourcingOwnersQueryDto {
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

export class SelectRequirementTrainerDto {
  @IsCrmId() trainerId!: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) proposedRate?: number;
}

export class BulkSelectRequirementTrainersDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ArrayUnique() @IsString({ each: true }) @MaxLength(64, { each: true }) trainerIds!: string[];
}

/**
 * Review of a trainer mapping. Approving also needs `expectedApprovedMappingId`: the mapping that was APPROVED when the
 * reviewer loaded the page (`null` when none was). If someone approved a trainer since, the request is 409 and nothing
 * changes, so two simultaneous approvals leave exactly one winner and a clear message for the other.
 */
export class ReviewRequirementTrainerDto {
  @IsIn(['APPROVED', 'REJECTED', 'REVIEWING']) status!: 'APPROVED' | 'REJECTED' | 'REVIEWING';
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) approvedRate?: number;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(1000) rejectionReason?: string;
  @ValidateIf((_object, value) => value !== null && value !== undefined) @IsCrmId() expectedApprovedMappingId?: string | null;
}
