import { Module } from '@nestjs/common';
import { LeaveService } from './leave.service';
import { LeaveController } from './leave.controller';
import { LeaveBalanceService } from './leave-balance.service';
import { GatewayModule } from '../../platform/gateway/gateway.module';
import { EmailModule } from '../../platform/email/email.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsModule } from '../../platform/settings/settings.module';
import { LeaveWorkingDayService } from './leave-working-day.service';
import { LeaveSettlementService } from './leave-settlement.service';
import { LeaveDayUpdateService } from './leave-day-update.service';
import { DailyAttendanceModule } from '../../platform/attendance/evaluation/daily-attendance.module';
import { EmployeeTimelineModule } from '../../platform/attendance/timeline/employee-timeline.module';
import { BusinessCalendarModule } from '../../platform/attendance/calendar/business-calendar.module';
import { CompOffService } from './comp-off.service';
import { CompOffController } from './comp-off.controller';
import { LeaveRoutingService } from './leave-routing.service';
import { LeaveEvidenceStorage } from './leave-evidence.storage';
import { LeaveSchedulerService } from './leave-scheduler.service';
import { UsersModule } from '../../core/users/users.module';
import { PolicyVersionModule } from '../../platform/attendance/policy/policy-version.module';
import { AttendanceRulesModule } from '../../platform/attendance/rules/attendance-rules.module';
import { LeaveBalancesService } from './balances/leave-balances.service';
import { LeaveBalancesController } from './balances/leave-balances.controller';

@Module({
  imports: [
    GatewayModule,
    EmailModule,
    NotificationsModule,
    SettingsModule,
    // LH-1: leave consumes the attendance foundation as the calendar authority
    // instead of keeping its own holiday and weekly-off rules.
    EmployeeTimelineModule,
    BusinessCalendarModule,
    PolicyVersionModule,
    AttendanceRulesModule,
    // An approval works out again the stored absent days it covers.
    DailyAttendanceModule,
    // Phase 3: leave setup issues are recorded through the shared service.
    UsersModule,
  ],
  providers: [LeaveService, LeaveBalanceService, LeaveWorkingDayService, LeaveSettlementService, LeaveDayUpdateService, CompOffService, LeaveRoutingService, LeaveEvidenceStorage, LeaveSchedulerService, LeaveBalancesService],
  controllers: [LeaveController, CompOffController, LeaveBalancesController],
  exports: [LeaveService, LeaveBalanceService, LeaveWorkingDayService, LeaveSettlementService, CompOffService, LeaveRoutingService, LeaveBalancesService],
})
export class LeaveModule {}
