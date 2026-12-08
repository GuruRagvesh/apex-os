import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Longest rejection reason kept. The service trims before it checks. */
export const LEAVE_REJECTION_REASON_MAX = 500;

/**
 * Body of PATCH /leave/:id/reject. The reason is optional: an empty or
 * whitespace-only reason is stored as no reason, and a rejection without a
 * body still works exactly as before.
 */
export class RejectLeaveRequestDto {
  @ApiProperty({ required: false, maxLength: LEAVE_REJECTION_REASON_MAX, example: 'Team already short that week' })
  @IsOptional()
  @IsString({ message: 'reason must be text' })
  @MaxLength(LEAVE_REJECTION_REASON_MAX, { message: `reason must be ${LEAVE_REJECTION_REASON_MAX} characters or fewer` })
  reason?: string;
}
