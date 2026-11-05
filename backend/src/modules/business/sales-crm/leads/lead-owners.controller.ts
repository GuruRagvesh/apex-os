import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { LeadOwnerEligibilityService } from './lead-owner-eligibility.service';

// Not a user directory: it answers one question, "who can a lead be handed
// to right now", and returns only id and name. Workspace access is required
// by the class guard and `leads.reassign` by the route. The owner-change and
// bulk routes re-check every target themselves.
@ApiTags('Sales CRM — Leads')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/lead-owners')
export class LeadOwnersController {
  constructor(private readonly eligibility: LeadOwnerEligibilityService) {}

  @Get()
  @RequireSalesCrmAction('leads.reassign')
  list() {
    return this.eligibility.listEligible();
  }
}
