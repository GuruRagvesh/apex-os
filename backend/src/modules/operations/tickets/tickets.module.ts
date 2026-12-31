import { Module } from '@nestjs/common';
import { TicketsService } from './tickets.service';
import { TicketsController } from './tickets.controller';
import { GatewayModule } from '../../platform/gateway/gateway.module';
import { EmailModule } from '../../platform/email/email.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { UploadsModule } from '../../platform/uploads/uploads.module';
import { TicketLedgerService } from './ticket-ledger.service';
import { TicketImportService } from './ticket-import.service';
import { TicketTemplatesController } from './ticket-templates.controller';
import { TicketTemplatesService } from './ticket-templates.service';
import { MyWorkController } from './my-work/my-work.controller';
import { MyWorkService } from './my-work/my-work.service';
import { TicketRequestsService } from './my-work/ticket-requests.service';
import { TodosController } from './my-work/todos.controller';
import { TodosService } from './my-work/todos.service';

@Module({
  imports: [GatewayModule, EmailModule, NotificationsModule, UploadsModule],
  providers: [TicketsService, TicketLedgerService, TicketImportService, TicketTemplatesService, MyWorkService, TicketRequestsService, TodosService],
  controllers: [TicketsController, TicketTemplatesController, MyWorkController, TodosController],
  exports: [TicketsService, TicketLedgerService],
})
export class TicketsModule {}
