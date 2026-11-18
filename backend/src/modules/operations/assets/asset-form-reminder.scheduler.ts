import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { COMPANY_CRON_TIMEZONE } from '../../../common/constants/company-time.constants';
import { AssetFormsService } from './asset-forms.service';

/** Reminder emails for unfilled asset forms, 10:00 India time, Monday to Friday. */
@Injectable()
export class AssetFormReminderScheduler {
  private readonly logger = new Logger(AssetFormReminderScheduler.name);

  constructor(private readonly forms: AssetFormsService) {}

  @Cron('0 10 * * 1-5', { name: 'asset-form-reminders', timeZone: COMPANY_CRON_TIMEZONE })
  async run() {
    try {
      const out = await this.forms.sendDueReminders();
      this.logger.log(`Asset form reminders: ${JSON.stringify(out)}`);
    } catch (error: any) {
      this.logger.warn(`Asset form reminders failed: ${error?.message ?? error}`);
    }
  }
}
