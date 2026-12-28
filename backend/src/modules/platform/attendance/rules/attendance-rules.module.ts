import { Module } from '@nestjs/common';
import { AttendanceRulesService } from './attendance-rules.service';
import { LeaveLedgerService } from './leave-ledger.service';

/**
 * The attendance and leave rules, and the leave ledger that follows the days.
 * Depends on nothing in Attendance or Leave, so both can import it. Its routes
 * live in RulesAdminModule, which needs the evaluator.
 */
@Module({
  providers: [AttendanceRulesService, LeaveLedgerService],
  exports: [AttendanceRulesService, LeaveLedgerService],
})
export class AttendanceRulesModule {}
