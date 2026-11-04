import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsObject, IsOptional, IsString, IsUrl, Length, Max, Min } from 'class-validator';

export class SalesCrmMasterRecordDto {
  @IsObject()
  data!: Record<string, unknown>;
}

export class SalesCrmArchiveRecordDto {
  @IsBoolean()
  archived!: boolean;
}

export class SalesCrmMasterListQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeArchived = false;
}

export class SalesCrmCacheCompanyDto {
  @IsString()
  @Length(1, 200)
  name!: string;

  @IsOptional()
  @IsUrl({ require_protocol: false })
  domain?: string;
}

export class SalesCrmSearchCompaniesDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(2, 100)
  search!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit = 10;
}
