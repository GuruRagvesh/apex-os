import { IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { ZONED_DATE_TIME_MESSAGE, ZONED_DATE_TIME_PATTERN } from '../../leads/dto/date-time.constants';

export const FOLLOWUP_STATUSES = ['Pending', 'Completed'] as const;

// Ported from the standalone CRM (backend/src/leads/dto/update-followup.dto.ts).
// There is no Cancelled status (D11-8); removal is deletion. At least one
// field is required, which the service checks.
export class UpdateFollowupDto {
  @IsOptional() @IsIn(FOLLOWUP_STATUSES) status?: (typeof FOLLOWUP_STATUSES)[number];
  @IsOptional() @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `dueAt ${ZONED_DATE_TIME_MESSAGE}` }) dueAt?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(500) nextAction?: string;
  @IsOptional() @IsString() @MaxLength(5000) note?: string;
}
