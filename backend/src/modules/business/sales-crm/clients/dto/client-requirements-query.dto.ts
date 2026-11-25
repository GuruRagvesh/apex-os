import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Query for GET /sales-crm/clients/:id/requirements . */
export class ClientRequirementsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize: number = 5;
  @IsOptional() @IsString() @MaxLength(200) search?: string;
}
