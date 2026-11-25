import { Transform, Type } from 'class-transformer';
import { IsDateString, IsDefined, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { DEAL_LIST_MAX_PAGE_SIZE, DEAL_PAYMENT_STATUSES, DEAL_STAGES, DEAL_STATUSES, DEAL_VALUE_MAX } from '../deal.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);

/** `POST /leads/:id/deals`. The stage and payment status default to the first of each vocabulary; the key makes a retry one deal. */
export class CreateDealDto {
  @IsOptional() @Transform(blankToUndefined) @IsCrmId() requirementId?: string;
  @IsOptional() @IsIn(DEAL_STAGES) stage?: string;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }) @Min(0) @Max(DEAL_VALUE_MAX) value?: number;
  @IsOptional() @IsIn(DEAL_PAYMENT_STATUSES) paymentStatus?: string;
  @IsOptional() @IsIn(DEAL_STATUSES) status?: string;
  @IsOptional() @IsDateString() expectedCloseAt?: string;
  @IsOptional() @Transform(trim) @Matches(/^[A-Za-z0-9._:-]{8,100}$/, { message: 'creationRequestId must be 8-100 characters of letters, digits, dot, dash, underscore or colon' }) creationRequestId?: string;
}

/**
 * `PATCH /deals/:id`. `expectedUpdatedAt` is the version the editor loaded: a stale one is 409 and nothing is written.
 * `requirementId` and `expectedCloseAt` may be `null` to clear them.
 */
export class UpdateDealDto {
  @IsOptional() @IsIn(DEAL_STAGES) stage?: string;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }) @Min(0) @Max(DEAL_VALUE_MAX) value?: number;
  @IsOptional() @IsIn(DEAL_PAYMENT_STATUSES) paymentStatus?: string;
  @IsOptional() @IsIn(DEAL_STATUSES) status?: string;
  @ValidateIf((o) => o.requirementId !== undefined && o.requirementId !== null) @Transform(blankToUndefined) @IsCrmId() requirementId?: string | null;
  @ValidateIf((o) => o.expectedCloseAt !== undefined && o.expectedCloseAt !== null) @IsDateString() expectedCloseAt?: string | null;
  @IsDefined({ message: 'expectedUpdatedAt is required' }) @IsString() @IsDateString() expectedUpdatedAt!: string;
}

/** `GET /deals`: a bounded, filterable page of the deals the caller's lead scope reaches. */
export class DealListQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(DEAL_LIST_MAX_PAGE_SIZE) pageSize: number = 25;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(200) search?: string;
  @IsOptional() @Transform(blankToUndefined) @IsIn(DEAL_STAGES) stage?: string;
  @IsOptional() @Transform(blankToUndefined) @IsIn(DEAL_PAYMENT_STATUSES) paymentStatus?: string;
  @IsOptional() @Transform(blankToUndefined) @IsIn(DEAL_STATUSES) status?: string;
  @IsOptional() @Transform(blankToUndefined) @IsCrmId() leadId?: string;
}
