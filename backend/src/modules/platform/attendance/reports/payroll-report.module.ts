import { Module } from '@nestjs/common';
import { PayrollReportService } from './payroll-report.service';
import { PayrollReportController } from './payroll-report.controller';
import { SettingsModule } from '../../settings/settings.module';
import { EmailModule } from '../../email/email.module';
import { AttendanceConsoleModule } from '../console/attendance-console.module';

/**
 * Monthly attendance for payroll.
 *
 * Reuses the existing settings and email modules rather than introducing a
 * second configuration store or a second mail stack. PrismaService, TVAService,
 * AccessPolicyService and EventLoggerService come from the global CommonModule.
 */
@Module({
  // The console module provides the monthly register, compared in the preview (P1-8).
  imports: [SettingsModule, EmailModule, AttendanceConsoleModule],
  controllers: [PayrollReportController],
  providers: [PayrollReportService],
  exports: [PayrollReportService],
})
export class PayrollReportModule {}
