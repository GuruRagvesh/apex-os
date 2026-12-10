import { IsDateString, IsIn, IsObject, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { LEAD_STAGES } from '../lead.constants';
import { IsCrmId } from './crm-id.decorator';
import { ZONED_DATE_TIME_MESSAGE, ZONED_DATE_TIME_PATTERN } from './date-time.constants';

// Ported from the standalone CRM (backend/src/leads/dto/stage-change.dto.ts).
export class StageChangeDto {
  @IsIn(LEAD_STAGES) stage!: string;
  @IsString() @MinLength(1) @MaxLength(5000) comment!: string;
  @IsOptional() @IsObject() stageDetails?: Record<string, string>;
  /** The stage the person saw when they decided. When it is no longer the lead's stage the change is 409 instead of an overwrite. */
  @IsOptional() @IsIn(LEAD_STAGES) expectedStage?: string;
  @IsOptional() @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `followupDueAt ${ZONED_DATE_TIME_MESSAGE}` }) followupDueAt?: string;
  @IsOptional() @IsString() @MaxLength(100) followupType?: string;
  @IsOptional() @IsString() @MaxLength(500) followupAction?: string;
  @IsOptional() @IsString() @MaxLength(5000) followupNote?: string;
  @IsOptional() @IsCrmId() completedFollowupId?: string;
  /** When the stage changed (the Date & time picker). Omitted: now. Now or any later time is accepted; an earlier one is 400. */
  @IsOptional() @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `occurredAt ${ZONED_DATE_TIME_MESSAGE}` }) occurredAt?: string;
  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, { message: 'stageChangeRequestId must be a valid UUID' })
  stageChangeRequestId?: string;
}
