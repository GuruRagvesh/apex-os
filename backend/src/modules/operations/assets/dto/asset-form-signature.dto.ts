import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ONLINE_SIGNATURE_METHODS } from '../asset-form-file-rules';

/**
 * The optional `signature` part of POST /asset-forms/:id/submit. The submit body
 * itself stays loosely typed (its nested asset blocks are validated by the
 * service), so the service runs class-validator on this part explicitly.
 * Unknown keys are refused.
 */
export class AssetFormSignatureDto {
  @ApiProperty({ enum: ONLINE_SIGNATURE_METHODS })
  @IsIn(ONLINE_SIGNATURE_METHODS as unknown as string[], { message: 'Choose how you sign: draw, type your name, or the tick box.' })
  method!: (typeof ONLINE_SIGNATURE_METHODS)[number];

  /** DRAWN: the canvas as a PNG data URL. Decoded and stored as a private file, never kept as text. */
  @ApiProperty({ required: false, example: 'data:image/png;base64,iVBORw0KGgo...' })
  @IsOptional()
  @IsString()
  // 200 KB of PNG is about 273 000 base64 characters.
  @MaxLength(280_000, { message: 'The signature picture is too large. Clear it and sign again.' })
  @Matches(/^data:image\/png;base64,/, { message: 'Draw your signature again: it did not arrive as a picture.' })
  image?: string;

  /** TYPED: the name the employee typed as their signature (must match the name in section 1). */
  @ApiProperty({ required: false, example: 'Asha Testname' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  typedName?: string;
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
