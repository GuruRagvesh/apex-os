import { IsIn, IsOptional } from 'class-validator';
import { COMMUNICATION_CHANNELS } from '../communication.constants';

/** R2 context query: an optional channel narrows the destinations returned. */
export class CommunicationContextQueryDto {
  @IsOptional() @IsIn(COMMUNICATION_CHANNELS as unknown as string[]) channel?: 'email' | 'whatsapp' | 'teams';
}
