import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AssetRegistryController } from './asset-registry.controller';
import { AssetsController } from './assets.controller';
import { AssetsService } from './assets.service';
import { AssetRecordsService } from './asset-records.service';
import { AssetWorkbookService } from './asset-workbook.service';
import { AssetFormsController } from './asset-forms.controller';
import { AssetFormsService } from './asset-forms.service';
import { AssetFormReminderScheduler } from './asset-form-reminder.scheduler';
import { EmailModule } from '../../platform/email/email.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [ConfigModule, EmailModule, NotificationsModule],
  controllers: [AssetsController, AssetRegistryController, AssetFormsController],
  providers: [AssetsService, AssetWorkbookService, AssetFormsService, AssetRecordsService, AssetFormReminderScheduler],
  exports: [AssetsService],
})
export class AssetsModule {}
