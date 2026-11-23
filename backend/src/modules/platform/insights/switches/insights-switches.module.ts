import { Module } from '@nestjs/common';
import { InsightsSwitchesController } from './insights-switches.controller';
import { InsightsSwitchesService } from './insights-switches.service';

/**
 * The insights on/off switches: the one place that WRITES insights settings.
 * Kept apart from InsightsModule, which stays read-only. PrismaService comes
 * from the global CommonModule.
 */
@Module({
  controllers: [InsightsSwitchesController],
  providers: [InsightsSwitchesService],
})
export class InsightsSwitchesModule {}
