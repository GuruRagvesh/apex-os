import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { ZONED_DATE_TIME_MESSAGE, ZONED_DATE_TIME_PATTERN } from '../../leads/dto/date-time.constants';

const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/**
 * Follow-up creation. Two ways to say when (exactly one is required):
 *  - `dueAt`, a zoned instant (the standalone CRM's shape);
 *  - the legacy Apex body `followupDate` (YYYY-MM-DD) with an optional
 *    `followupTime` (HH:mm), read as Asia/Kolkata local time.
 * The existing client sends only type, note, followupDate and followupTime, so
 * `type` and `nextAction` are optional (defaults 'General' and 'Follow up').
 */
export class CreateFollowupDto {
  @IsOptional() @Transform(blankToUndefined) @IsString() @MinLength(1) @MaxLength(100) type?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MinLength(1) @MaxLength(500) nextAction?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(5000) note?: string;
  @IsOptional() @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `dueAt ${ZONED_DATE_TIME_MESSAGE}` }) dueAt?: string;
  @IsOptional() @Transform(blankToUndefined) @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'followupDate must be YYYY-MM-DD' }) followupDate?: string;
  @IsOptional() @Transform(blankToUndefined) @Matches(/^\d{2}:\d{2}$/, { message: 'followupTime must be HH:mm' }) followupTime?: string;
  /** Accepted for the existing client; a new follow-up is always Pending. */
  @IsOptional() @IsIn(['Pending']) status?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) creationRequestId?: string;
}
