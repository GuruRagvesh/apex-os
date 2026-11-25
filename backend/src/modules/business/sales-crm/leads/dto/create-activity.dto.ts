import { IsDateString, IsObject, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { IsCrmId } from './crm-id.decorator';
import { ZONED_DATE_TIME_MESSAGE, ZONED_DATE_TIME_PATTERN } from './date-time.constants';

/**
 * Source fields plus the legacy Apex fields the existing client still sends
 * (`stage`, `followupDate`, `followupTime`). `occurredAt` accepts any ISO date
 * string because the existing client does not send a zone offset.
 */
export class CreateActivityDto {
  @IsString() @MinLength(1) @MaxLength(100) activityType!: string;
  @IsOptional() @IsString() @MaxLength(5000) comment?: string;
  @IsOptional() @IsString() @MaxLength(5000) message?: string;
  @IsOptional() @IsObject() stageDetails?: Record<string, string>;
  @IsOptional() @IsDateString() occurredAt?: string;
  @IsOptional() @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `followupDueAt ${ZONED_DATE_TIME_MESSAGE}` }) followupDueAt?: string;
  @IsOptional() @IsString() @MaxLength(100) followupType?: string;
  @IsOptional() @IsString() @MaxLength(500) followupAction?: string;
  @IsOptional() @IsString() @MaxLength(5000) followupNote?: string;
  @IsOptional() @IsCrmId() completedFollowupId?: string;
  // Legacy client fields (kept working, see LeadActivityService.addActivity).
  @IsOptional() @IsString() @MaxLength(100) stage?: string;
  @IsOptional() @IsString() @MaxLength(20) followupDate?: string;
  @IsOptional() @IsString() @MaxLength(20) followupTime?: string;
}
