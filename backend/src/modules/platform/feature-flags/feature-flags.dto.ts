import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsString, Length } from 'class-validator';
import { FEATURE_FLAGS, type FeatureFlag } from './feature-flags.definitions';

export const REASON_MIN = 3;
export const REASON_MAX = 500;

/** PATCH /feature-flags/:flag: one of the known switches, exactly as written. */
export class FeatureFlagParamDto {
  @IsIn(FEATURE_FLAGS)
  flag!: FeatureFlag;
}

/** A real boolean and a reason (trimmed, 3-500 characters). Other fields are refused by the global pipe. */
export class SetFeatureFlagDto {
  @IsBoolean()
  enabled!: boolean;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(REASON_MIN, REASON_MAX)
  reason!: string;
}
