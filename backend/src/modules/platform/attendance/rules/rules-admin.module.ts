import { Module } from '@nestjs/common';
import { DailyAttendanceModule } from '../evaluation/daily-attendance.module';
import { AttendanceRulesController } from './attendance-rules.controller';
import { AttendanceRulesModule } from './attendance-rules.module';
import { RulesRecalculationService } from './rules-recalculation.service';

/** The routes for the rules, the leave record and the recalculation. */
@Module({
  imports: [AttendanceRulesModule, DailyAttendanceModule],
  controllers: [AttendanceRulesController],
  providers: [RulesRecalculationService],
})
export class RulesAdminModule {}
