import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CLIENT_OPTIONS_MAX } from '../clients.constants';

/** Query for GET /sales-crm/clients/options (pickers). */
export class ClientOptionsQueryDto {
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(CLIENT_OPTIONS_MAX) limit: number = 25;
}
