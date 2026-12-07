import { Transform } from 'class-transformer';
import { IsDateString, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { ZONED_DATE_TIME_MESSAGE, ZONED_DATE_TIME_PATTERN } from '../../leads/dto/date-time.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);

/**
 * Ported from the standalone CRM (`CreateClientFollowupDto`). `dueAt` is a zoned instant (the client sends the
 * India-time date and time converted with an explicit offset); the service requires it to be in the future.
 */
export class CreateClientFollowupDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) type!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(500) nextAction!: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(10000) comment?: string;
  @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `dueAt ${ZONED_DATE_TIME_MESSAGE}` }) dueAt!: string;
}
