import { Module } from '@nestjs/common';
import { PolicyVersionService } from './policy-version.service';

/**
 * Versioned policy lifecycle (Attendance Base Layer, BL-4).
 *
 * Still no controller of its own. The admin surface this module was waiting
 * for now exists: AttendancePolicyController, in the attendance settings
 * module, which supplies the authority that approve() does not carry and maps
 * the maker-checker refusals onto status codes. Activation stays restricted
 * here, to ADMIN or SUPER_ADMIN and never the draft's creator.
 *
 * TVAService and PrismaService arrive through the global CommonModule.
 */
@Module({
  providers: [PolicyVersionService],
  exports: [PolicyVersionService],
})
export class PolicyVersionModule {}
