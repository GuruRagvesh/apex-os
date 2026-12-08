import { BadRequestException } from '@nestjs/common';
import { plainToInstance, Transform } from 'class-transformer';
import { IsDefined, IsIn, IsISO8601, IsOptional, IsString, Matches, MaxLength, MinLength, validateSync } from 'class-validator';
import { RETIRE_STATUSES, type RetireStatus } from './asset-states';

/**
 * Bodies of the HR status actions on one asset (Block 7 item 2): mark missing,
 * found again (with an optional note) and retire with a reason. Validated here, in code; the columns come from
 * migration 20261205133846_hr_assets_additive (no CHECK constraint).
 */
export const STATUS_TEXT_MAX = 500;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class MarkMissingDto {
  @IsDefined({ message: 'Add the date it went missing.' })
  @Transform(trimmed)
  @Matches(DATE_ONLY, { message: 'missingSince must be a date written yyyy-MM-dd.' })
  @IsISO8601({ strict: true }, { message: 'missingSince is not a real date.' })
  missingSince!: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(STATUS_TEXT_MAX, { message: `The last-seen note can be at most ${STATUS_TEXT_MAX} characters.` })
  lastSeenNote?: string | null;
}

export class MarkFoundDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(STATUS_TEXT_MAX, { message: `The note can be at most ${STATUS_TEXT_MAX} characters.` })
  note?: string | null;
}

export class RetireAssetDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsIn([...RETIRE_STATUSES], { message: 'Choose why it leaves: scrapped, sold, lost or returned to the vendor.' })
  status!: RetireStatus;

  @IsDefined({ message: 'Add the reason it is retired.' })
  @Transform(trimmed)
  @IsString({ message: 'Add the reason it is retired.' })
  @MinLength(1, { message: 'Add the reason it is retired.' })
  @MaxLength(STATUS_TEXT_MAX, { message: `The reason can be at most ${STATUS_TEXT_MAX} characters.` })
  reason!: string;
}

/** Validate a body against one of the DTOs above: unknown fields are refused (400). */
export function readStatusBody<T extends object>(cls: new () => T, body: unknown): T {
  const dto = plainToInstance(cls, (body && typeof body === 'object' ? body : {}) as object, { enableImplicitConversion: false });
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})).join(' '));
  return dto;
}

/** yyyy-MM-dd (already validated) as the Date a @db.Date column takes. */
export const dateColumn = (value: string) => new Date(`${value}T00:00:00.000Z`);
