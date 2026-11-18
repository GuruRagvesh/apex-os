import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { CommunicationsService } from './communications.service';

/**
 * WP-19 R1: integration status for Settings. Visible only with `crm.settings.manage` (D-19.13). The response holds the
 * resolved mode and per-channel availability only: no configuration names or values, no provider hosts and no
 * credential state, and no provider is ever contacted to produce it.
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
}
