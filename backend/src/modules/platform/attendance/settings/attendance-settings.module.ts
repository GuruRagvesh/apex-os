import { Module } from '@nestjs/common';
import { SettingsModule } from '../../settings/settings.module';
import { PolicyVersionModule } from '../policy/policy-version.module';
import { AttendanceSettingsService } from './attendance-settings.service';
import { AttendanceSettingsController } from './attendance-settings.controller';
import { AttendancePolicyAdminService } from './attendance-policy-admin.service';
import { AttendancePolicyController } from './attendance-policy.controller';

/**
 * Attendance Settings (Phase 8).
 *
 * PrismaService, AccessPolicyService and EventLoggerService arrive through the
 * global CommonModule. SettingsModule and PolicyVersionModule are imported to
 * READ the configuration this screen describes.
 *
 * It deliberately does NOT import the importer, the evaluator or the payroll
 * report. Settings describe and govern those, and a dependency here would
 * invite configuration logic to start reaching into the paths it is supposed to
 * be describing. The Finance recipients are read through the payroll module's
 * own AppSetting key rather than through its service, for the same reason --
 * and every write still goes to the owner.
 */
@Module({
  // Both are READ here. Writes stay with their owners: policy changes go
  // through PolicyVersionService's lifecycle, Finance recipients through the
  // payroll controller. This module introduces no second store.
  imports: [SettingsModule, PolicyVersionModule],
  controllers: [AttendanceSettingsController, AttendancePolicyController],
  providers: [AttendanceSettingsService, AttendancePolicyAdminService],
  exports: [AttendanceSettingsService, AttendancePolicyAdminService],
})
export class AttendanceSettingsModule {}
