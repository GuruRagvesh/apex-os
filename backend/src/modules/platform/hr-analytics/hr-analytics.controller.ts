import { Controller, Get, Header, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { HrAccessService, type HrAccessView, type HrTab, type HrTabView } from './hr-access.service';
import { PeopleCsvQueryDto, PeopleQueryDto } from './people/hr-people.dto';
import { HrPeopleService } from './people/hr-people.service';
import type { PeopleTabData } from './people/hr-people.types';
import { AttendanceQueryDto, DailyQueryDto, MonthlyExportQueryDto, MonthlyQueryDto, RequestsQueryDto } from './attendance/hr-attendance.dto';
import { HrAttendanceService } from './attendance/hr-attendance.service';
import type { AttendanceTabData, DailyRegisterData, MonthlyRegisterData, RequestsData } from './attendance/hr-attendance.types';

/**
 *   GET /api/hr-analytics/access      what the signed-in user may see (sidebar, tabs, My assets)
 *   GET /api/hr-analytics/tabs/:tab   placeholder for People / Attendance / Assets:
 *                                     404 while switched off, 403 for employees and interns,
 *                                     otherwise the scope and the people it counts
 *   GET /api/hr-analytics/people      the People tab: every card, chart and list, filters applied here
 *   GET /api/hr-analytics/people/export.csv   the People list as CSV (HR and admins only)
 *   GET /api/hr-analytics/attendance          Attendance analytics: cards and charts, filters applied here
 *   GET /api/hr-analytics/attendance/daily    the daily register for one day
 *   GET /api/hr-analytics/attendance/daily/export.xlsx   that register as Excel (HR and admins only)
 *   GET /api/hr-analytics/attendance/monthly  the monthly register (monthly report day rules)
 *   GET /api/hr-analytics/attendance/monthly/export   the monthly report file (xlsx or zip) for
 *                                     exactly the register's people (any HR Attendance viewer)
 *   GET /api/hr-analytics/attendance/requests corrections and leave requests; deciding uses the
 *                                     existing decision endpoints, unchanged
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
    private readonly attendanceTab: HrAttendanceService,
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

  @Get('attendance')
  @Header('Cache-Control', 'no-store')
  attendance(@CurrentUser() user: any, @Query() query: AttendanceQueryDto): Promise<AttendanceTabData> {
    return this.attendanceTab.analytics(user, query);
  }

  @Get('attendance/daily')
  @Header('Cache-Control', 'no-store')
  attendanceDaily(@CurrentUser() user: any, @Query() query: DailyQueryDto): Promise<DailyRegisterData> {
    return this.attendanceTab.daily(user, query);
  }

  @Get('attendance/daily/export.xlsx')
  @Header('Cache-Control', 'no-store')
  async attendanceDailyXlsx(@CurrentUser() user: any, @Query() query: DailyQueryDto, @Res() res: Response): Promise<void> {
    const { filename, buffer } = await this.attendanceTab.dailyXlsx(user, query);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Get('attendance/monthly')
  @Header('Cache-Control', 'no-store')
  attendanceMonthly(@CurrentUser() user: any, @Query() query: MonthlyQueryDto): Promise<MonthlyRegisterData> {
    return this.attendanceTab.monthly(user, query);
  }

  @Get('attendance/monthly/export')
  @Header('Cache-Control', 'no-store')
  async attendanceMonthlyExport(@CurrentUser() user: any, @Query() query: MonthlyExportQueryDto, @Res() res: Response): Promise<void> {
    const { filename, buffer, contentType } = await this.attendanceTab.monthlyExport(user, query);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  }

  @Get('attendance/requests')
  @Header('Cache-Control', 'no-store')
  attendanceRequests(@CurrentUser() user: any, @Query() query: RequestsQueryDto): Promise<RequestsData> {
    return this.attendanceTab.requests(user, query);
  }

  @Get('tabs/:tab')
  @Header('Cache-Control', 'no-store')
  tab(@CurrentUser() user: any, @Param('tab') tab: string): Promise<HrTabView> {
    return this.hr.tab(user, tab as HrTab);
  }
}
