import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { COMMUNICATION_CHANNELS, COMMUNICATION_LIMITS } from '../communication.constants';

/** R6 history query: optional channel filter and keyset cursor (the id of the last record on the previous page). */
export class CommunicationHistoryQueryDto {
  @IsOptional() @IsIn(COMMUNICATION_CHANNELS as unknown as string[]) channel?: 'email' | 'whatsapp' | 'teams';
  @IsOptional() @IsCrmId() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(COMMUNICATION_LIMITS.historyLimitMax) limit?: number;
}
