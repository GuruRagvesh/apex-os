import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { IsCrmId } from '../../leads/dto/crm-id.decorator';
import { CLIENT_LIST_MAX_PAGE_SIZE } from '../clients.constants';

/** Query for GET /sales-crm/clients. Search covers the company name, industry and contact names and e-mails. */
export class ClientListQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(CLIENT_LIST_MAX_PAGE_SIZE) pageSize: number = 25;
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsString() @MaxLength(30) status?: string;
  @IsOptional() @IsString() @MaxLength(50) classification?: string;
  @IsOptional() @IsCrmId() ownerId?: string;
  @IsOptional() @IsIn(['companyName', 'createdAt', 'empanelledAt']) sortBy: 'companyName' | 'createdAt' | 'empanelledAt' = 'companyName';
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection: 'asc' | 'desc' = 'asc';
}
