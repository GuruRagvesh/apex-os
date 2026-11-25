import { Transform } from 'class-transformer';
import { IsDateString, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Ported from the standalone CRM (`CreateTrainerActivityDto`): the activity type is free text there. */
export class CreateTrainerActivityDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) activityType!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(10000) comment!: string;
  @IsOptional() @IsDateString() occurredAt?: string;
}
