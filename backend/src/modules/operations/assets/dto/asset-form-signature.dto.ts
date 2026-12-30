import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ONLINE_SIGNATURE_METHODS } from '../asset-form-file-rules';

/**
 * The `signature` part of POST /asset-forms/:id/submit. The submit body itself
 * stays loosely typed (its nested asset blocks are validated by the service), so
 * the service runs class-validator on this part explicitly. Unknown keys are refused.
 */
export class AssetFormSignatureDto {
  @ApiProperty({ enum: ONLINE_SIGNATURE_METHODS })
  @IsIn(ONLINE_SIGNATURE_METHODS as unknown as string[], { message: 'Take your photo before you submit the form.' })
  method!: (typeof ONLINE_SIGNATURE_METHODS)[number];

  /** The photo the employee took on this form (POST /asset-forms/:id/photo). */
  @ApiProperty()
  @IsString({ message: 'Take your photo before you submit the form.' })
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'Take your photo before you submit the form.' })
  photoId!: string;
}

/** GET /asset-forms?batchId= : HR's list, optionally one batch only. */
export class ListAssetFormsQueryDto {
  @ApiProperty({ required: false, example: 'AFB-20261208-1A2B3C' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9-]+$/, { message: 'batchId is not a batch code.' })
  batchId?: string;
}
