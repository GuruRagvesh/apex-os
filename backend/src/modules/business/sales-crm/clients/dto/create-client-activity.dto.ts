import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CLIENT_ACTIVITY_TYPES } from '../clients.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Ported from the standalone CRM (`CreateClientActivityDto`). */
export class CreateClientActivityDto {
  @IsIn(CLIENT_ACTIVITY_TYPES) activityType!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(10000) comment!: string;
  @IsOptional() @IsDateString() occurredAt?: string;
}
