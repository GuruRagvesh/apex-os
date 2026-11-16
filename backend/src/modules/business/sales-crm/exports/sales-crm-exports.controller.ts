import { BadRequestException, Controller, Get, Param, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { isSalesCrmMasterCollection, SalesCrmMasterCollection } from '../master-data/sales-crm-master-data.constants';
import { SalesCrmExportsService } from './sales-crm-exports.service';

@ApiTags('Sales CRM — Exports')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/exports')
export class SalesCrmExportsController {
  constructor(private readonly service: SalesCrmExportsService) {}

  @Get('master/:collection')
  @RequireSalesCrmAction('database.export')
  async master(@Param('collection') value: string, @CurrentUser() actor: any, @Res() response: Response) {
    const result = await this.service.masterCsv(this.collection(value), actor);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
    // Without this the browser cannot read the server's file name on a cross-origin request.
    response.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(result.content);
  }

  private collection(value: string): SalesCrmMasterCollection {
    if (!isSalesCrmMasterCollection(value)) throw new BadRequestException('Unsupported master-data collection');
    return value;
  }
}
