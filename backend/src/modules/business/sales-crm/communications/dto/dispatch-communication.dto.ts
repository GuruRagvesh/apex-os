import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { ZONED_DATE_TIME_MESSAGE, ZONED_DATE_TIME_PATTERN } from '../../leads/dto/date-time.constants';
import { COMMUNICATION_CHANNELS, COMMUNICATION_LIMITS, TEAMS_RECIPIENT_TYPES } from '../communication.constants';

/** A Teams recipient is an internal Apex id only (D-19.9): never an address. */
export class TeamsRecipientDto {
  @IsIn(TEAMS_RECIPIENT_TYPES as unknown as string[]) type!: 'user' | 'team' | 'department';
  @IsCrmId() id!: string;
}

export class CommunicationFollowupDto {
  @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `dueAt ${ZONED_DATE_TIME_MESSAGE}` }) dueAt!: string;
  @IsString() @MinLength(1) @MaxLength(COMMUNICATION_LIMITS.followupNextActionMax) nextAction!: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(COMMUNICATION_LIMITS.followupTypeMax) type?: string;
}

/**
 * Fields shared by R4 preview and R5 dispatch. There is no actor, sender or recipient address field: the actor is the
 * authenticated user and destinations are references resolved on the server.
 *
 * Manual text: `body` (and `subject` for email/Teams) without a template; placeholders are refused (slice 1 rule).
 * Template: `templateId` + `templateRevision`; `subject`/`body` are optional and, when sent, are the user's edit of the
 * template text (recorded as `templateEdited`). The template is re-read and revalidated on the server either way.
 */
export class CommunicationMessageDto {
  @IsIn(COMMUNICATION_CHANNELS as unknown as string[]) channel!: 'email' | 'whatsapp' | 'teams';

  @IsOptional() @IsString() @MaxLength(COMMUNICATION_LIMITS.destinationRefMax) @Matches(/^lead\.(email|phone|alternatePhone|phones:[A-Za-z0-9_-]{1,64})$/, { message: 'destinationRef must be a lead destination reference' })
  destinationRef?: string;

  @IsOptional() @IsArray() @ArrayMinSize(COMMUNICATION_LIMITS.teamsRecipientsMin) @ArrayMaxSize(COMMUNICATION_LIMITS.teamsRecipientsMax) @ValidateNested({ each: true }) @Type(() => TeamsRecipientDto)
  recipients?: TeamsRecipientDto[];

  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,80}$/, { message: 'templateId must be a valid template id' }) templateId?: string;

  @IsOptional() @IsInt() @Min(1) @Max(999_999) templateRevision?: number;

  @IsOptional() @IsString() @MaxLength(COMMUNICATION_LIMITS.subjectMax) subject?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(COMMUNICATION_LIMITS.bodyInputMax) body?: string;
}

/** R5 dispatch body. */
export class DispatchCommunicationDto extends CommunicationMessageDto {
  /** Must be exactly `true`; anything else is 400 SALES_CRM_COMMUNICATION_CONFIRM_REQUIRED. */
  @IsBoolean() confirm!: boolean;

  @IsOptional() @ValidateNested() @Type(() => CommunicationFollowupDto) followup?: CommunicationFollowupDto;
}

/** R4 preview body: read-only, so no confirm, key or follow-up; `followupDueAt` only feeds `{{follow_up_date}}`. */
export class PreviewCommunicationDto extends CommunicationMessageDto {
  @IsOptional() @IsDateString() @Matches(ZONED_DATE_TIME_PATTERN, { message: `followupDueAt ${ZONED_DATE_TIME_MESSAGE}` }) followupDueAt?: string;
}
