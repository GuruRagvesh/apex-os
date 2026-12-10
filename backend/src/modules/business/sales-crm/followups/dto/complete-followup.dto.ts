import { Transform } from 'class-transformer';
import { IsDateString, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { ZONED_DATE_TIME_MESSAGE, ZONED_DATE_TIME_PATTERN } from '../../leads/dto/date-time.constants';

// Ported from the standalone CRM (backend/src/leads/dto/complete-followup.dto.ts).
export class CompleteFollowupDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(1) @MaxLength(5000)
  completionNote!: string;

  /** When the follow-up was done (the Date & time picker); saved as the "Follow-up Done" activity's time. Omitted: now. A future time is 400. */
  @IsOptional() @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `occurredAt ${ZONED_DATE_TIME_MESSAGE}` })
  occurredAt?: string;
}
