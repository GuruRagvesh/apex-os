import { PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsDefined, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { MANUAL_ACTIVITY_TYPES, REQUIREMENT_LIST_MAX_PAGE_SIZE, REQUIREMENT_NOTE_VISIBILITIES, REQUIREMENT_PRIORITIES, REQUIREMENT_STATUSES, FULFILLED_REQUIREMENT_STATUSES } from '../requirement.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);
const REQUEST_KEY = /^[A-Za-z0-9._:-]{8,200}$/;

/**
 * Fields a requirement carries however it is created. Money is `>= 0`; the database CHECKs are the second line, these
 * give controlled 400 messages. The owner is never taken from the body (the creator becomes the owner), so there is no
 * owner field here.
 */
export class RequirementFieldsDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) title!: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(10000) details?: string;
  @IsOptional() @IsIn(REQUIREMENT_PRIORITIES) priority?: string;
  @IsOptional() @IsIn(REQUIREMENT_STATUSES) status?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(250) timeline?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(100) category?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(150, { each: true }) technologies?: string[];
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(30) deliveryMode?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(250) location?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) batchSize?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) requirementBudget?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) trainerBudget?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) commercialValue?: number;
  @IsOptional() @Transform(blankToUndefined) @IsDateString() trainingStartDate?: string;
  @IsOptional() @Transform(blankToUndefined) @IsDateString() trainingEndDate?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) numberOfBatches?: number;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(20) costMode?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) costPerUnit?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) trainingDuration?: number;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(100) customTrainingCategory?: string;
  @IsOptional() @IsCrmId() sourcingLeadId?: string;
}

/** `POST /leads/:id/requirements` and the lead stage capture. `creationRequestId` makes a retry one requirement. */
export class CreateLeadRequirementDto extends RequirementFieldsDto {
  /** Required only when the lead is not linked to a canonical client; never creates a duplicate client. */
  @IsOptional() @IsCrmId() clientId?: string;
  /** Optional contact selected from the lead's linked client. The client itself always comes from the lead. */
  @IsOptional() @IsCrmId() pocId?: string;
  @IsOptional() @Matches(REQUEST_KEY, { message: 'creationRequestId must be 8-200 characters of letters, digits, dot, dash, underscore or colon' }) creationRequestId?: string;
  /** Accepted for the legacy body and ignored: the creator becomes the owner. */
  @IsOptional() @IsString() @MaxLength(64) ownerId?: string;
}

/** `POST /requirements/fulfilled`: a requirement entered directly in the pipeline; the client and its contact are required. */
export class CreatePipelineRequirementDto extends RequirementFieldsDto {
  @IsCrmId() clientId!: string;
  @IsCrmId() pocId!: string;
  @IsOptional() @Matches(REQUEST_KEY, { message: 'creationRequestId must be 8-200 characters of letters, digits, dot, dash, underscore or colon' }) creationRequestId?: string;
}

class OptionalFieldsDto extends PartialType(RequirementFieldsDto) {}

/**
 * `PATCH /requirements/:id` (Route B, D12-1). Every field optional; `expectedUpdatedAt` is required (D12-12): the
 * `updatedAt` of the version the editor loaded, so an edit can never overwrite someone else's change silently.
 */
export class UpdateRequirementDto extends OptionalFieldsDto {
  @IsOptional() @IsCrmId() clientId?: string;
  @IsOptional() @IsCrmId() pocId?: string;
  @IsDefined({ message: 'expectedUpdatedAt is required' }) @IsDateString() expectedUpdatedAt!: string;
}

export class RequirementListQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(REQUIREMENT_LIST_MAX_PAGE_SIZE) pageSize: number = 25;
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsString() @MaxLength(50) status?: string;
  @IsOptional() @IsCrmId() clientId?: string;
}

export class CreateRequirementActivityDto {
  @IsIn(MANUAL_ACTIVITY_TYPES) activityType!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(10000) comment!: string;
  @IsOptional() @IsDateString() occurredAt?: string;
}

export class CreateRequirementNoteDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(10000) body!: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(100) category?: string;
  @IsOptional() @IsIn(REQUIREMENT_NOTE_VISIBILITIES) visibility?: string;
}

export class ChangeRequirementOwnerDto {
  @IsCrmId() ownerId!: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(1000) reason?: string;
}

export class UpdateFulfilledStatusDto {
  @IsIn(FULFILLED_REQUIREMENT_STATUSES) status!: string;
}
