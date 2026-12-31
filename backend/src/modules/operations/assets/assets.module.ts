import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AssetRegistryController } from './asset-registry.controller';
import { AssetsController } from './assets.controller';
import { AssetsService } from './assets.service';
import { AssetRecordsService } from './asset-records.service';
import { AssetWorkbookService } from './asset-workbook.service';
import { AssetChecksService } from './asset-checks.service';
import { AssetFormsController } from './asset-forms.controller';
import { AssetFormsService } from './asset-forms.service';
import { AssetFormReminderScheduler } from './asset-form-reminder.scheduler';
import { AssetMailService } from './asset-mail.service';
import { AssetTicketsController } from './asset-tickets.controller';
import { AssetTicketsService } from './asset-tickets.service';
import { AssetRequestPhotosService, AssetRequestPhotoStorage } from './asset-request-photos.service';
import { AssetFormFilesService } from './asset-form-files.service';
import { AssetFormFileStorage } from './asset-form-file.storage';
import { EmailModule } from '../../platform/email/email.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BusinessCalendarModule } from '../../platform/attendance/calendar/business-calendar.module';
import { TicketsModule } from '../tickets/tickets.module';

@Module({
  imports: [BusinessCalendarModule, ConfigModule, EmailModule, NotificationsModule, TicketsModule],
  controllers: [AssetsController, AssetRegistryController, AssetFormsController, AssetTicketsController],
  providers: [AssetsService, AssetWorkbookService, AssetChecksService, AssetFormsService, AssetRecordsService, AssetFormReminderScheduler, AssetMailService, AssetTicketsService, AssetRequestPhotosService, AssetRequestPhotoStorage, AssetFormFilesService, AssetFormFileStorage],
  exports: [AssetsService, AssetTicketsService],
})
export class AssetsModule {}
