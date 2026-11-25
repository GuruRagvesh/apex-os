import { Module } from '@nestjs/common';
import { BrandingController } from './branding.controller';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { EmailModule } from '../email/email.module';
import { PolicyCenterService } from './policy-center.service';

@Module({
  imports: [EmailModule],
  controllers: [SettingsController, BrandingController],
  providers: [SettingsService, PolicyCenterService],
  exports: [SettingsService],
})
export class SettingsModule {}
