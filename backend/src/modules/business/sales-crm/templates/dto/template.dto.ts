import { Transform, Type } from 'class-transformer';
import { IsDefined, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { TEMPLATE_CATEGORIES, TEMPLATE_CHANNELS, TEMPLATE_LIMITS, TEMPLATE_STATUSES } from '../template-catalog';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);
const SINGLE_LINE = /^[^\u0000-\u001F\u007F]*$/;
const MAX_REVISION = 999_999;
/** The DTO only bounds the body by the largest channel limit; the per-channel limit is in template-validation.ts. */
const BODY_MAX = Math.max(...Object.values(TEMPLATE_LIMITS.bodyMax));

/** An optional reason for the template history; content rules (HTML, placeholders, per-channel limits) are in the service. */
class TemplateReasonDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) @Matches(SINGLE_LINE, { message: 'reason must be a single line' })
  reason?: string;
}

export class CreateTemplateDto extends TemplateReasonDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(TEMPLATE_LIMITS.nameMax)
  name!: string;

  @IsIn(TEMPLATE_CHANNELS as unknown as string[])
  channel!: string;

  @IsIn(TEMPLATE_CATEGORIES)
  category!: string;

  @IsOptional() @IsString() @MaxLength(TEMPLATE_LIMITS.subjectMax + 50)
  subject?: string;

  @IsString() @MinLength(1) @MaxLength(BODY_MAX + 200)
  body!: string;
}

export class UpdateTemplateDto extends CreateTemplateDto {
  @IsDefined() @IsInt() @Min(1) @Max(MAX_REVISION)
  expectedRevision!: number;
}

export class TemplateStatusDto extends TemplateReasonDto {
  @IsIn(TEMPLATE_STATUSES as unknown as string[])
  status!: 'active' | 'inactive';

  @IsDefined() @IsInt() @Min(1) @Max(MAX_REVISION)
  expectedRevision!: number;
}

export class TemplateIdParamDto {
  @IsCrmId()
  id!: string;
}

export class TemplateListQueryDto {
  @IsOptional() @IsIn(TEMPLATE_CHANNELS as unknown as string[]) channel?: string;
  @IsOptional() @IsIn(TEMPLATE_CATEGORIES) category?: string;
  @IsOptional() @IsIn(TEMPLATE_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10_000) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize: number = 25;
}

export class TemplateVersionsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_REVISION) cursor?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit: number = 20;
}

/** Either a saved template id, or an inline draft (channel + body, subject optional). Sample data only, never a record. */
export class PreviewTemplateDto {
  @IsOptional() @IsCrmId() templateId?: string;
  @IsOptional() @IsIn(TEMPLATE_CHANNELS as unknown as string[]) channel?: string;
  @IsOptional() @IsString() @MaxLength(TEMPLATE_LIMITS.subjectMax + 50) subject?: string;
  @IsOptional() @IsString() @MaxLength(BODY_MAX + 200) body?: string;
}
