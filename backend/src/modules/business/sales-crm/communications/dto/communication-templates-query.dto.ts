import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { COMMUNICATION_CHANNELS } from '../communication.constants';

/** R3 query: a channel is required; the category must belong to that channel (checked by the reader). */
export class CommunicationTemplatesQueryDto {
  @IsIn(COMMUNICATION_CHANNELS as unknown as string[]) channel!: 'email' | 'whatsapp' | 'teams';
  @IsOptional() @IsString() @Matches(/^[a-z_]{1,50}$/, { message: 'category must be a template category key' }) category?: string;
}
