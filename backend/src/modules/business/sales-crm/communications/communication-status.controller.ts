import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { CommunicationsService } from './communications.service';
import { CommunicationTemplatesQueryDto } from './dto/communication-templates-query.dto';

/**
 * Company-wide communication routes (WP-19 R1 and R3).
 *
 * R1 status is visible only with `crm.settings.manage` (D-19.13). It holds the resolved mode and per-channel
 * availability only: no configuration names or values, no provider hosts and no credential state, and no provider is
 * ever contacted to produce it.
 *
 * R3 lists active composer templates for anyone with `leads.activity.create` (D-19.5). WP-18 management routes stay
 * under `crm.settings.manage` and are not duplicated here.
 */
@ApiTags('Sales CRM — Communications')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/communications')
export class CommunicationStatusController {
  constructor(private readonly communications: CommunicationsService) {}

  @Get('status')
  @RequireSalesCrmAction('crm.settings.manage')
  status() {
    return this.communications.status();
  }

  @Get('templates')
  @RequireSalesCrmAction('leads.activity.create')
  templates(@Query() query: CommunicationTemplatesQueryDto) {
    return this.communications.listTemplates(query.channel, query.category);
  }
}
