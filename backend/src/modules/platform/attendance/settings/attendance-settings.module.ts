import { Module } from '@nestjs/common';
import { AttendanceSettingsService } from './attendance-settings.service';
import { AttendanceSettingsController } from './attendance-settings.controller';

/**
 * Attendance Settings (Phase 8).
 *
 * PrismaService, AccessPolicyService and EventLoggerService arrive through the
 * global CommonModule, so this module declares no imports of its own.
 *
 * It deliberately does not import the importer, the evaluator or the payroll
 * report: settings describe and govern those, and a dependency on them here
 * would invite configuration logic to start reaching into the paths it is
 * supposed to be describing.
 */
@Module({
  controllers: [AttendanceSettingsController],
  providers: [AttendanceSettingsService],
  exports: [AttendanceSettingsService],
})
export class AttendanceSettingsModule {}
