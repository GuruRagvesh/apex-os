import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { JourneyListQueryDto } from './journey.dto';
import { JourneyService } from './journey.service';

// Read only. Which clients and requirements a person sees is decided in the service, by their Sales CRM scope.
@ApiTags('Sales CRM — Client journey')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/journey')
export class JourneyController {
  constructor(private readonly journey: JourneyService) {}

  @Get()
  @RequireSalesCrmAction('leads.view')
  list(@Query() query: JourneyListQueryDto, @CurrentUser() user: any) {
    return this.journey.list(query, user);
  }

  @Get(':kind/:id')
  @RequireSalesCrmAction('leads.view')
  detail(@Param('kind') kind: string, @Param('id') id: string, @CurrentUser() user: any) {
    if (kind !== 'lead' && kind !== 'requirement') throw new NotFoundException('Client journey not found');
    return this.journey.detail(kind, id, user);
  }
}
