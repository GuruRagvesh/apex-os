import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { COMPANY_CRON_TIMEZONE } from '../../../common/constants/company-time.constants';
import { AssetFormsService } from './asset-forms.service';
import { AssetTicketsService } from './asset-tickets.service';

/**
 * 10:00 India time, Monday to Friday: reminder emails for unfilled asset forms (to the
 * employee) and for asset tickets waiting for HR's decision (to HR).
 */
@Injectable()
export class AssetFormReminderScheduler {
  private readonly logger = new Logger(AssetFormReminderScheduler.name);

  constructor(private readonly forms: AssetFormsService, private readonly assetTickets: AssetTicketsService) {}

  @Cron('0 10 * * 1-5', { name: 'asset-form-reminders', timeZone: COMPANY_CRON_TIMEZONE })
  async run() {
    try {
      const out = await this.forms.sendDueReminders();
      this.logger.log(`Asset form reminders: ${JSON.stringify(out)}`);
    } catch (error: any) {
      this.logger.warn(`Asset form reminders failed: ${error?.message ?? error}`);
    }
    try {
      const out = await this.assetTickets.sendHrReminders();
      this.logger.log(`Asset ticket reminders to HR: ${JSON.stringify(out)}`);
    } catch (error: any) {
      this.logger.warn(`Asset ticket reminders to HR failed: ${error?.message ?? error}`);
    }
  }
}
