import { Module } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { ProjectsController } from './projects.controller';
import { ProjectLinksService } from './space/project-links.service';
import { ProjectSpaceController } from './space/project-space.controller';
import { ProjectSpaceService } from './space/project-space.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { UploadsModule } from '../../platform/uploads/uploads.module';
import { SalesCrmAccessModule } from '../../business/sales-crm/access/sales-crm-access.module';

@Module({
  imports: [NotificationsModule, UploadsModule, SalesCrmAccessModule],
  providers: [ProjectsService, ProjectLinksService, ProjectSpaceService],
  controllers: [ProjectsController, ProjectSpaceController],
  exports: [ProjectsService],
})
export class ProjectsModule {}
