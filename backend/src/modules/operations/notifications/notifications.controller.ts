import { Controller, Get, Patch, Delete, Param, Query, UseGuards, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Body, Post, Req } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private notificationsService: NotificationsService) {}

  @Get()
  findAll(@CurrentUser() user: any, @Query('unread') unread?: string) {
    return this.notificationsService.findByUser(user.id, unread === 'true');
  }

  // Specific static routes MUST come before parameterised ones
  @Get('unread-count')
  getUnreadCount(@CurrentUser() user: any) {
    return this.notificationsService.getUnreadCount(user.id);
  }

  @Get('push/configuration')
  getPushConfiguration() {
    return this.notificationsService.getPushConfiguration();
  }

  @Post('push/subscriptions')
  subscribe(@CurrentUser() user: any, @Body() subscription: any, @Req() request: any) {
    return this.notificationsService.subscribe(user.id, subscription, request.headers?.['user-agent']);
  }

  @Delete('push/subscriptions')
  unsubscribe(@CurrentUser() user: any, @Body('endpoint') endpoint: unknown) {
    return this.notificationsService.unsubscribe(user.id, endpoint);
  }

  @Patch('mark-all-read')
  markAllRead(@CurrentUser() user: any) {
    return this.notificationsService.markAllRead(user.id);
  }

  // Notification ids are cuids (schema: @default(cuid())), so no UUID check here: it refused every
  // real notification. Ownership is still enforced: read filters by userId, delete checks the owner.
  @Patch(':id/read')
  markRead(@Param('id') id: string, @CurrentUser() user: any) {
    return this.notificationsService.markRead(id, user.id);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() user: any) {
    const notification = await this.notificationsService.findById(id);
    if (!notification) throw new NotFoundException('Notification not found');
    if (notification.userId !== user.id) throw new ForbiddenException('Cannot delete another user\'s notification');
    return this.notificationsService.remove(id);
  }
}
