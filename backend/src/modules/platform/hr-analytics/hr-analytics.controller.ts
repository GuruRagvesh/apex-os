import { Controller, Get, Header, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { HrAccessService, type HrAccessView, type HrTab, type HrTabView } from './hr-access.service';
import { PeopleCsvQueryDto, PeopleQueryDto } from './people/hr-people.dto';
import { HrPeopleService } from './people/hr-people.service';
import type { PeopleTabData } from './people/hr-people.types';

/**
 *   GET /api/hr-analytics/access      what the signed-in user may see (sidebar, tabs, My assets)
 *   GET /api/hr-analytics/tabs/:tab   placeholder for People / Attendance / Assets:
 *                                     404 while switched off, 403 for employees and interns,
 *                                     otherwise the scope and the people it counts
 *   GET /api/hr-analytics/people      the People tab: every card, chart and list, filters applied here
 *   GET /api/hr-analytics/people/export.csv   the People list as CSV (HR and admins only)
 *
 * Role checks live in HrAccessService because the HR flag (on any role) cannot
 * be expressed with @Roles. Reads only.
 */
@ApiTags('HR Management')
@Controller('hr-analytics')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HrAnalyticsController {
  constructor(
    private readonly hr: HrAccessService,
    private readonly peopleTab: HrPeopleService,
  ) {}

  @Get('access')
  @Header('Cache-Control', 'no-store')
  access(@CurrentUser() user: any): Promise<HrAccessView> {
    return this.hr.access(user);
  }

  @Get('people')
  @Header('Cache-Control', 'no-store')
  people(@CurrentUser() user: any, @Query() query: PeopleQueryDto): Promise<PeopleTabData> {
    return this.peopleTab.people(user, query);
  }

  @Get('people/export.csv')
  @Header('Cache-Control', 'no-store')
  async peopleCsv(@CurrentUser() user: any, @Query() query: PeopleCsvQueryDto, @Res() res: Response): Promise<void> {
    const { filename, body } = await this.peopleTab.csv(user, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(body);
  }

  @Get('tabs/:tab')
  @Header('Cache-Control', 'no-store')
  tab(@CurrentUser() user: any, @Param('tab') tab: string): Promise<HrTabView> {
    return this.hr.tab(user, tab as HrTab);
  }
}
