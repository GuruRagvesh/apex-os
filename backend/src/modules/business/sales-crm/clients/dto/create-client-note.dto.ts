import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CLIENT_NOTE_VISIBILITIES } from '../clients.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);

/** Ported from the standalone CRM (`CreateClientNoteDto`); the default visibility is OWNER. */
export class CreateClientNoteDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(10000) body!: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(100) category?: string;
  @IsOptional() @IsIn(CLIENT_NOTE_VISIBILITIES) visibility?: string;
}
