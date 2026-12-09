import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { MANAGER_DECISIONS, ON_BEHALF_REASON_MAX } from '../asset-ticket-rules';

/**
 * POST /asset-tickets/:id/manager-decision. Only the decision, a note and (an admin deciding
 * on the manager's behalf) a reason: who the manager is comes from the stored request and
 * the token, never from the body.
 * Unknown keys are refused by the global ValidationPipe (forbidNonWhitelisted).
 */
export class ManagerDecisionDto {
  @ApiProperty({ enum: MANAGER_DECISIONS })
  @IsIn(MANAGER_DECISIONS as unknown as string[], { message: 'Choose Approve or Not approve.' })
  decision!: (typeof MANAGER_DECISIONS)[number];

  @ApiProperty({ required: false, example: 'Use the spare monitor in the office first.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000, { message: 'The note can be at most 1000 characters.' })
  note?: string;

  /** Admins on the manager's behalf: required for them (checked in the service), ignored for the manager. */
  @ApiProperty({ required: false, example: 'The manager is on long leave.' })
  @IsOptional()
  @IsString()
  @MaxLength(ON_BEHALF_REASON_MAX, { message: `The reason can be at most ${ON_BEHALF_REASON_MAX} characters.` })
  reason?: string;
}
