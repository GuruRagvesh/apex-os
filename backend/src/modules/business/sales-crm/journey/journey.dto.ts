import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { JOURNEY_STAGES, JourneyStage } from './journey.rules';

export const JOURNEY_SHOW = ['active', 'stuck', 'all'] as const;
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value);

/** `GET /sales-crm/journey`. `active` leaves out what ended (lost, closed, cancelled, invalid). */
export class JourneyListQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize: number = 25;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(200) search?: string;
  @IsOptional() @Transform(blankToUndefined) @IsIn(JOURNEY_STAGES) stage?: JourneyStage;
  @IsOptional() @Transform(blankToUndefined) @IsIn(JOURNEY_SHOW) show: (typeof JOURNEY_SHOW)[number] = 'active';
}
