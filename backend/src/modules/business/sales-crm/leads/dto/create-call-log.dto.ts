import { IsDateString, IsIn, IsInt, IsNumberString, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { ZONED_DATE_TIME_MESSAGE, ZONED_DATE_TIME_PATTERN } from './date-time.constants';

// Ported from the standalone CRM (backend/src/leads/dto/create-call-log.dto.ts).
export const CALL_OUTCOMES = ['Connected', 'Not answered', 'Busy', 'Invalid number', 'Callback requested', 'Not interested', 'Converted to meeting'] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export class CreateCallLogDto {
  @IsString() @MinLength(7) @MaxLength(50) phoneUsed!: string;
  @IsString() @IsIn(CALL_OUTCOMES) callOutcome!: CallOutcome;
  @IsInt() @Min(0) @Max(1440) durationMinutes!: number;
  @IsString() @MinLength(1) @MaxLength(5000) notes!: string;
  @IsOptional() @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `followupDueAt ${ZONED_DATE_TIME_MESSAGE}` }) followupDueAt?: string;
  @IsOptional() @IsString() @MaxLength(500) nextAction?: string;
  /** When the call happened (the Date & time picker). Omitted: now. Now or any later time is accepted; an earlier one is 400. */
  @IsOptional() @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `occurredAt ${ZONED_DATE_TIME_MESSAGE}` }) occurredAt?: string;
  @IsOptional() @IsNumberString() latitude?: string;
  @IsOptional() @IsNumberString() longitude?: string;
  @IsOptional() @IsNumberString() accuracy?: string;
  @IsOptional() @IsDateString() locationTimestamp?: string;
  @IsOptional() @IsString() @MaxLength(100) locationSource?: string;
  @IsOptional() @IsString() @MaxLength(100) locationUserId?: string;
  @IsOptional() @IsString() @MaxLength(500) locationNotes?: string;
}
