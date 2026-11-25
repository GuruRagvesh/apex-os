import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUrl, MaxLength, Min, MinLength } from 'class-validator';
import { TRAINER_DOCUMENT_TYPES } from '../trainers.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);

/**
 * Ported from the standalone CRM (`RegisterTrainerDocumentDto`). Only an external http(s) link is registered: there
 * is no upload route (D13-6). The category is one of the known categories rather than free text.
 */
export class RegisterTrainerDocumentDto {
  @Transform(trim) @IsIn(TRAINER_DOCUMENT_TYPES) category!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(255) fileName!: string;
  @Transform(trim) @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) @MaxLength(1000) url!: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(150) mimeType?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) sizeBytes?: number;
}
