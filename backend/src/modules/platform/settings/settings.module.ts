import { Module } from '@nestjs/common';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { EmailModule } from '../email/email.module';
import { PolicyCenterService } from './policy-center.service';
import { PolicyVersionModule } from '../attendance/policy/policy-version.module';

@Module({
  imports: [EmailModule, PolicyVersionModule],
  controllers: [SettingsController],
  providers: [SettingsService, PolicyCenterService],
  exports: [SettingsService],
})
export class SettingsModule {}
