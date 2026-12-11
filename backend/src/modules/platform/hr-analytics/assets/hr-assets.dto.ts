import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ASSET_ENTITIES } from '../../../operations/assets/asset-register-fields';
import { AGE_FILTERS, OWNERSHIP_FILTERS, STATUS_FILTERS, WARRANTY_FILTERS } from './hr-assets.compute';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** The filters every Assets view shares. Every field only narrows. */
export class AssetsFilterDto {
  /** A department id, or "none" for people with no department (the holder's department). */
  @IsOptional()
  @Matches(ID, { message: 'departmentId is not an id' })
  departmentId?: string;

  /** An asset type id, or "none" for items with no type. */
  @IsOptional()
  @Matches(ID, { message: 'typeId is not an id' })
  typeId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  /** The asset type's category as written, or "none" for types with no category. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  category?: string;

  /** The company (entity) on the item, or "none" for not recorded. */
  @IsOptional()
  @IsIn([...ASSET_ENTITIES, 'none'], { message: `entity must be one of ${ASSET_ENTITIES.join(', ')} or none` })
  entity?: string;

  /** Brand and model as written (any case), or "none" for not recorded. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  model?: string;

  /** Where the item is today, or the damaged / missing flag. */
  @IsOptional()
  @IsIn([...STATUS_FILTERS])
  status?: (typeof STATUS_FILTERS)[number];

  @IsOptional()
  @IsIn([...OWNERSHIP_FILTERS])
  ownership?: (typeof OWNERSHIP_FILTERS)[number];

  /** Financial year added: "fy" + the year it starts in. */
  @IsOptional()
  @Matches(/^fy\d{4}$/, { message: 'year must be written fyYYYY' })
  year?: string;

  @IsOptional()
  @IsIn([...WARRANTY_FILTERS])
  warranty?: (typeof WARRANTY_FILTERS)[number];

  @IsOptional()
  @IsIn([...AGE_FILTERS])
  age?: (typeof AGE_FILTERS)[number];

  /** "missing" = rented items with no monthly rent written down (from the Monthly rent card). */
  @IsOptional()
  @IsIn(['missing'])
  rent?: 'missing';

  /** The dates picked: only items added in these months. Both missing = All time. */
  @IsOptional()
  @Matches(MONTH, { message: 'from must be written yyyy-MM' })
  from?: string;

  @IsOptional()
  @Matches(MONTH, { message: 'to must be written yyyy-MM' })
  to?: string;
}

/** GET /hr-analytics/assets. Missing dates = this financial year so far. */
export class AssetsQueryDto extends AssetsFilterDto {}

/** GET /hr-analytics/assets/register (and its CSV). */
export class AssetsRegisterQueryDto extends AssetsFilterDto {
  @IsOptional()
  @IsIn(['asset', 'person'])
  view?: 'asset' | 'person';

  /** "1" = needs attention only. */
  @IsOptional()
  @IsIn(['0', '1'])
  attention?: '0' | '1';

  /** "1" = also retired items (sold, lost, scrapped, returned to the vendor). Off by default. */
  @IsOptional()
  @IsIn(['0', '1'])
  retired?: '0' | '1';
}

export const ASSET_ID = ID;
