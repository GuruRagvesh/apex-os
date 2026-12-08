import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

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
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  search?: string;
}

/** GET /hr-analytics/assets. Missing dates = this financial year so far. */
export class AssetsQueryDto extends AssetsFilterDto {
  @IsOptional()
  @Matches(MONTH, { message: 'from must be written yyyy-MM' })
  from?: string;

  @IsOptional()
  @Matches(MONTH, { message: 'to must be written yyyy-MM' })
  to?: string;
}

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
