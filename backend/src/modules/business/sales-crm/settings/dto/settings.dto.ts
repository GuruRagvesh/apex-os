import { Transform, Type } from 'class-transformer';
import { IsDefined, IsISO8601, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { SNAPSHOT_MAX_VERSION } from '../settings-documents.repository';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Single-line text: no control characters at all. */
const SINGLE_LINE = /^[^\u0000-\u001F\u007F]*$/;
/** Multi-line text: tab, newline and carriage return allowed, other control characters refused. */
const MULTI_LINE = /^[^\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]*$/;

/**
 * `reason` is validated for type and length here; its presence (3+ characters) is checked by the service so a missing
 * reason returns the specific SALES_CRM_REASON_REQUIRED code.
 */
class ReasonDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) @Matches(SINGLE_LINE, { message: 'reason must be a single line' })
  reason?: string;
}

export class UpdateConfigurationDto extends ReasonDto {
  @IsDefined() @IsInt() @Min(0) @Max(SNAPSHOT_MAX_VERSION)
  expectedVersion!: number;

  /** Deep, per-key validation happens in crm-configuration.schema.ts. */
  @IsDefined() @IsObject()
  config!: Record<string, unknown>;
}

export class RestoreConfigurationDto extends ReasonDto {
  @IsDefined() @IsInt() @Min(0) @Max(SNAPSHOT_MAX_VERSION)
  expectedVersion!: number;
}

export class SettingsVersionParamDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(SNAPSHOT_MAX_VERSION)
  version!: number;
}

export class SettingsVersionsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(SNAPSHOT_MAX_VERSION)
  cursor?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50)
  limit: number = 20;
}

export class UpdateCompanyProfileDto extends ReasonDto {
  /** The `updatedAt` the client last read, or null when it saw no profile. Required either way. */
  @ValidateIf((o) => o.expectedUpdatedAt !== null) @IsDefined() @IsISO8601({ strict: true })
  expectedUpdatedAt!: string | null;

  @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) @Matches(SINGLE_LINE, { message: 'companyName must be a single line' })
  companyName!: string;

  @Transform(trim) @IsString() @MinLength(1) @MaxLength(5000) @Matches(MULTI_LINE, { message: 'companyAddress must not contain control characters' })
  companyAddress!: string;

  /** An IANA time zone; checked against the runtime's zone database in the service. */
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) @Matches(/^[A-Za-z0-9_+\-/]+$/, { message: 'timezone must be an IANA time zone' })
  timezone!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)) @IsString() @Matches(/^[A-Z]{3}$/, { message: 'currency must be a three-letter ISO 4217 code' })
  currency!: string;

  @Transform(trim) @IsString() @MinLength(1) @MaxLength(500) @Matches(MULTI_LINE, { message: 'contactDetails must not contain control characters' })
  contactDetails!: string;
}
