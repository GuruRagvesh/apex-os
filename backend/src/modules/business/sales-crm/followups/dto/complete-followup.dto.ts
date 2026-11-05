import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

// Ported from the standalone CRM (backend/src/leads/dto/complete-followup.dto.ts).
export class CompleteFollowupDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(1) @MaxLength(5000)
  completionNote!: string;
}
