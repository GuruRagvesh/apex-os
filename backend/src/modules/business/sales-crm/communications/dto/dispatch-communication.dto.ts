import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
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
 * R5 dispatch body (slice 1: manual text only; template fields arrive in slice 2 and are rejected until then by
 * `forbidNonWhitelisted`). There is no actor, sender or recipient address field: the actor is the authenticated
 * user and destinations are references resolved on the server.
 */
export class DispatchCommunicationDto {
  @IsIn(COMMUNICATION_CHANNELS as unknown as string[]) channel!: 'email' | 'whatsapp' | 'teams';

  @IsOptional() @IsString() @MaxLength(COMMUNICATION_LIMITS.destinationRefMax) @Matches(/^lead\.(email|phone|alternatePhone|phones:[A-Za-z0-9_-]{1,64})$/, { message: 'destinationRef must be a lead destination reference' })
  destinationRef?: string;

  @IsOptional() @IsArray() @ArrayMinSize(COMMUNICATION_LIMITS.teamsRecipientsMin) @ArrayMaxSize(COMMUNICATION_LIMITS.teamsRecipientsMax) @ValidateNested({ each: true }) @Type(() => TeamsRecipientDto)
  recipients?: TeamsRecipientDto[];

  @IsOptional() @IsString() @MaxLength(COMMUNICATION_LIMITS.subjectMax) subject?: string;

  @IsString() @MinLength(1) @MaxLength(COMMUNICATION_LIMITS.bodyInputMax) body!: string;

  /** Must be exactly `true`; anything else is 400 SALES_CRM_COMMUNICATION_CONFIRM_REQUIRED. */
  @IsBoolean() confirm!: boolean;

  @IsOptional() @ValidateNested() @Type(() => CommunicationFollowupDto) followup?: CommunicationFollowupDto;
}
