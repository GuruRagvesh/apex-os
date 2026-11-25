import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** The completion note is required (as for lead follow-ups); it is recorded as a client activity. */
export class CompleteClientFollowupDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(1) @MaxLength(5000)
  completionNote!: string;
}
