import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { AttendanceRulesService } from './attendance-rules.service';
import { LeaveLedgerService } from './leave-ledger.service';
import { RulesRecalculationService } from './rules-recalculation.service';

/** The attendance and leave rules, and each person's leave record. Every route is authorised in its service. */
@ApiTags('Attendance Rules')
@Controller('attendance/rules')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class AttendanceRulesController {
  constructor(
    private readonly rules: AttendanceRulesService,
    private readonly ledger: LeaveLedgerService,
    private readonly recalculation: RulesRecalculationService,
  ) {}

  @Get()
  overview(@CurrentUser() user: any) {
    return this.rules.overview(user);
  }

  @Post()
  save(@CurrentUser() user: any, @Body() body: any) {
    return this.rules.save(user, body);
  }

  @Get('recalculation')
  people(@CurrentUser() user: any, @Query('year') year?: string) {
    return this.recalculation.people(user, year);
  }

  @Get('recalculation/:userId')
  preview(@CurrentUser() user: any, @Param('userId') userId: string, @Query('year') year?: string) {
    return this.recalculation.preview(user, userId, year);
  }

  @Post('recalculation/:userId')
  apply(@CurrentUser() user: any, @Param('userId') userId: string, @Body() body: any) {
    return this.recalculation.apply(user, userId, body?.year);
  }

  @Get('ledger/:userId')
  statement(@CurrentUser() user: any, @Param('userId') userId: string, @Query('year') year?: string) {
    return this.ledger.statement(user, userId, year);
  }

  @Post('ledger/:userId/adjustments')
  adjust(@CurrentUser() user: any, @Param('userId') userId: string, @Body() body: any) {
    return this.ledger.adjust(user, userId, body);
  }

  @Post('ledger/:userId/numbers')
  setNumbers(@CurrentUser() user: any, @Param('userId') userId: string, @Body() body: any) {
    return this.ledger.setNumbers(user, userId, body);
  }
}
