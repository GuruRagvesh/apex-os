import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { plainToInstance, Transform } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  validateSync,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
  Validate,
} from 'class-validator';

/**
 * The register fields added by migration 20261205133846_hr_assets_additive
 * (brand, model, serial number, specs, warranty end, condition, entity).
 * The Add and Edit forms send them next to the older fields; the older columns
 * (brandModel, modelNumber, specification) keep being filled from them so the
 * Inventory page, asset forms and the Excel export read what they always read.
 */

/** The item's condition, as the HR Assets design draws it (New, Good, Fair, Damaged). */
export const ASSET_CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'DAMAGED'] as const;
export type AssetCondition = (typeof ASSET_CONDITIONS)[number];

/** Structured specs, only for types with hasSpecs (laptops, desktops). Matches the schema note {cpu, ramGb, storageGb, other}. */
export const SPEC_KEYS = ['cpu', 'ramGb', 'storageGb', 'other'] as const;
export type AssetSpecs = Partial<Record<(typeof SPEC_KEYS)[number], string>>;
const SPEC_VALUE_MAX = 80;

/** The companies Apex knows that own or rent an item. Another rental company can be typed; the name is stored as shown. */
export const ASSET_ENTITIES = ['Company', 'VRN', 'Dot & Dash'] as const;
export const ENTITY_MAX = 60;
/** One spelling per company: a known name in any capitals becomes its own label, anything else stays as typed. */
export const readEntityName = (value: unknown): string | null => {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  return ASSET_ENTITIES.find((known) => known.toUpperCase() === name.toUpperCase()) ?? (name || null);
};

export const REGISTER_FIELD_LIMITS = { brand: 80, model: 120, serialNumber: 120 } as const;
export const REGISTER_FIELDS = ['brand', 'model', 'serialNumber', 'specs', 'warrantyEndsOn', 'condition', 'entityName'] as const;
type RegisterField = (typeof REGISTER_FIELDS)[number];

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Text is trimmed; empty text means "clear it". */
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

@ValidatorConstraint({ name: 'assetSpecs' })
class AssetSpecsShape implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (value === null || value === undefined) return true;
    if (typeof value !== 'object' || Array.isArray(value)) return false;
    const entries = Object.entries(value as Record<string, unknown>);
    return entries.every(([key, v]) => (SPEC_KEYS as readonly string[]).includes(key) && (v === null || (typeof v === 'string' && v.trim().length <= SPEC_VALUE_MAX)));
  }
  defaultMessage() {
    return `specs can hold only ${SPEC_KEYS.join(', ')}, each as text of at most ${SPEC_VALUE_MAX} characters.`;
  }
}

export class AssetRegisterFieldsDto {
  @IsOptional() @Transform(trimmed) @IsString() @MaxLength(REGISTER_FIELD_LIMITS.brand)
  brand?: string | null;

  @IsOptional() @Transform(trimmed) @IsString() @MaxLength(REGISTER_FIELD_LIMITS.model)
  model?: string | null;

  @IsOptional() @Transform(trimmed) @IsString() @MaxLength(REGISTER_FIELD_LIMITS.serialNumber)
  serialNumber?: string | null;

  @IsOptional() @Validate(AssetSpecsShape)
  specs?: AssetSpecs | null;

  @IsOptional() @Transform(trimmed) @Matches(DATE_ONLY, { message: 'warrantyEndsOn must be a date written yyyy-MM-dd.' }) @IsISO8601({ strict: true }, { message: 'warrantyEndsOn is not a real date.' })
  warrantyEndsOn?: string | null;

  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() || null : value)) @IsIn([...ASSET_CONDITIONS], { message: `condition must be one of ${ASSET_CONDITIONS.join(', ')}.` })
  condition?: AssetCondition | null;

  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? readEntityName(value) : value)) @IsString({ message: 'entityName must be a company name.' }) @MaxLength(ENTITY_MAX, { message: `A company name can be at most ${ENTITY_MAX} characters.` })
  entityName?: string | null;
}

/** The register fields as the database columns take them. Only the fields the request sent are present. */
export interface RegisterFieldValues {
  brand?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  specs?: AssetSpecs | null;
  warrantyEndsOn?: Date | null;
  condition?: AssetCondition | null;
  entityName?: string | null;
}

/** Trimmed specs with empty values dropped; null when nothing is left. */
export function cleanSpecs(specs: AssetSpecs | null | undefined): AssetSpecs | null {
  if (!specs) return null;
  const out: AssetSpecs = {};
  for (const key of SPEC_KEYS) {
    const v = specs[key];
    if (typeof v === 'string' && v.trim()) out[key] = v.trim();
  }
  return Object.keys(out).length ? out : null;
}

/** Validate and read the register fields a request sent. Undefined = not sent; empty text or null clears. */
export function readRegisterFields(body: Record<string, unknown> | null | undefined): RegisterFieldValues {
  const sent = Object.fromEntries(REGISTER_FIELDS.filter((key) => body?.[key] !== undefined).map((key) => [key, body![key]])) as Partial<Record<RegisterField, unknown>>;
  if (!Object.keys(sent).length) return {};
  const dto = plainToInstance(AssetRegisterFieldsDto, sent, { enableImplicitConversion: false });
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})).join(' '));
  const out: RegisterFieldValues = {};
  for (const key of Object.keys(sent) as RegisterField[]) {
    if (key === 'specs') out.specs = cleanSpecs(dto.specs);
    else if (key === 'warrantyEndsOn') out.warrantyEndsOn = dto.warrantyEndsOn ? new Date(`${dto.warrantyEndsOn}T00:00:00.000Z`) : null;
    else (out as any)[key] = (dto as any)[key] ?? null;
  }
  return out;
}

/** "Brand model" for the older brandModel column; null when neither is set. */
export const joinBrandModel = (brand: string | null | undefined, model: string | null | undefined): string | null =>
  [brand, model].map((s) => (s ?? '').trim()).filter(Boolean).join(' ') || null;

/** The specs as one line for the older specification column: "Intel i5 · 16 GB RAM · 512 GB". */
export function specsText(specs: AssetSpecs | null | undefined): string | null {
  if (!specs) return null;
  const gb = (v: string | undefined, suffix: string) => (v ? (/^\d+(\.\d+)?$/.test(v) ? `${v} GB${suffix}` : v) : null);
  const parts = [specs.cpu ?? null, gb(specs.ramGb, ' RAM'), gb(specs.storageGb, ''), specs.other ?? null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** A JSON column takes Prisma.DbNull, not null, to clear it. */
export const specsColumn = (specs: AssetSpecs | null) => (specs ? (specs as Prisma.InputJsonValue) : Prisma.DbNull);
