import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { isSalesCrmMasterCollection, SalesCrmMasterCollection } from './sales-crm-master-data.constants';
import { SalesCrmMasterDataService } from './sales-crm-master-data.service';
import { SalesCrmArchiveRecordDto, SalesCrmCacheCompanyDto, SalesCrmMasterListQueryDto, SalesCrmMasterRecordDto, SalesCrmSearchCompaniesDto } from './dto/sales-crm-master-data.dto';

@ApiTags('Sales CRM — Master data')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/database/:collection')
export class SalesCrmMasterDataController {
  private readonly service: SalesCrmMasterDataService;
  constructor(service: SalesCrmMasterDataService) { this.service = service; }

  @Get()
  @RequireSalesCrmAction('database.view')
  list(@Param('collection') value: string, @Query() query: SalesCrmMasterListQueryDto, @CurrentUser() actor: any) { return this.service.list(this.collection(value), query, actor); }

  @Post()
  @RequireSalesCrmAction('database.manage')
  create(@Param('collection') value: string, @Body() dto: SalesCrmMasterRecordDto, @CurrentUser() actor: any) { return this.service.create(this.collection(value), dto.data, actor); }

  @Patch(':id')
  @RequireSalesCrmAction('database.manage')
  update(@Param('collection') value: string, @Param('id') id: string, @Body() dto: SalesCrmMasterRecordDto, @CurrentUser() actor: any) { return this.service.update(this.collection(value), id, dto.data, actor); }

  @Post(':id/archive')
  @RequireSalesCrmAction('database.archive')
  archive(@Param('collection') value: string, @Param('id') id: string, @Body() dto: SalesCrmArchiveRecordDto, @CurrentUser() actor: any) { return this.service.archive(this.collection(value), id, dto.archived, actor); }

  private collection(value: string): SalesCrmMasterCollection {
    if (!isSalesCrmMasterCollection(value)) throw new BadRequestException('Unsupported master-data collection');
    return value;
  }
}

@ApiTags('Sales CRM — Company lookup')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/companies')
export class SalesCrmCompanyResolutionController {
  private readonly service: SalesCrmMasterDataService;
  constructor(service: SalesCrmMasterDataService) { this.service = service; }

  @Get('search')
  @RequireSalesCrmAction('leads.create')
  search(@Query() query: SalesCrmSearchCompaniesDto) { return this.service.searchCompanies(query.search, query.limit); }

  @Post('cache')
  @RequireSalesCrmAction('leads.create')
  cache(@Body() dto: SalesCrmCacheCompanyDto, @CurrentUser() actor: any) { return this.service.cacheCompany(dto.name, dto.domain, actor); }
}
