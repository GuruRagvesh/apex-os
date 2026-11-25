import { BadRequestException, Controller, Get, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { isSalesCrmMasterCollection, SalesCrmMasterCollection } from '../master-data/sales-crm-master-data.constants';
import { SalesCrmImportHistoryQueryDto, SalesCrmImportQueryDto } from './dto/sales-crm-import.dto';
import { SalesCrmImportsService } from './sales-crm-imports.service';

const IMPORT_UPLOAD = { limits: { fileSize: 5 * 1024 * 1024, files: 1 } };

@ApiTags('Sales CRM — Imports')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/imports')
export class SalesCrmImportsController {
  constructor(private readonly service: SalesCrmImportsService) {}

  @Post('leads')
  @RequireSalesCrmAction('leads.import')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', IMPORT_UPLOAD))
  lead(@UploadedFile() file: Express.Multer.File | undefined, @Query() query: SalesCrmImportQueryDto, @CurrentUser() actor: any) {
    if (!file) throw new BadRequestException('An import file is required');
    return this.service.lead(file, query.dryRun, actor);
  }

  @Post('master/:collection')
  @RequireSalesCrmAction('database.import')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', IMPORT_UPLOAD))
  master(@Param('collection') value: string, @UploadedFile() file: Express.Multer.File | undefined, @Query() query: SalesCrmImportQueryDto, @CurrentUser() actor: any) {
    if (!file) throw new BadRequestException('An import file is required');
    return this.service.masterData(this.collection(value), file, query.dryRun, actor);
  }

  @Get('history/leads')
  @RequireSalesCrmAction('leads.import')
  leadHistory(@Query() query: SalesCrmImportHistoryQueryDto, @CurrentUser() actor: any) { return this.service.history(query, actor, 'leads'); }

  @Get('history/master')
  @RequireSalesCrmAction('database.import')
  masterHistory(@Query() query: SalesCrmImportHistoryQueryDto, @CurrentUser() actor: any) { return this.service.history(query, actor, 'master'); }

  private collection(value: string): SalesCrmMasterCollection {
    if (!isSalesCrmMasterCollection(value)) throw new BadRequestException('Unsupported master-data collection');
    return value;
  }
}
