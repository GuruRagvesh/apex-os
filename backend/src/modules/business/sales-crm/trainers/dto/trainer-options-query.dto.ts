import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { TRAINER_AVAILABILITIES, TRAINER_OPTIONS_MAX } from '../trainers.constants';

/** Query for GET /sales-crm/trainers/options (pickers). The answer never carries a rate. */
export class TrainerOptionsQueryDto {
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsString() @MaxLength(200) technology?: string;
  @IsOptional() @IsIn(TRAINER_AVAILABILITIES) availability?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(TRAINER_OPTIONS_MAX) limit: number = 25;
}
