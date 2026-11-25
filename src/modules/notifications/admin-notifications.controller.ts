import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { AdminNotificationsService } from './admin-notifications.service.js';
import { LowStockAlertService } from './low-stock-alert.service.js';
import { ListAdminNotificationsQueryDto } from './dto/list-admin-notifications-query.dto.js';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('admin/notifications')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminNotificationsController {
  constructor(
    private readonly notifications: AdminNotificationsService,
    private readonly lowStock: LowStockAlertService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Admin inbox page + live unread count in meta' })
  list(@Query() query: ListAdminNotificationsQueryDto) {
    return this.notifications.list(query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Unread badge only (cheap poll for the header)' })
  unreadCount() {
    return this.notifications.unreadCount();
  }

  @Post('scan-low-stock')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Re-read live stock levels and raise an alert for every SKU at or below its own threshold (idempotent)',
  })
  scanLowStock() {
    return this.lowStock.scan();
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark every unread notification as read' })
  markAllRead() {
    return this.notifications.markAllRead();
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark one notification as read (idempotent)' })
  markRead(@Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(id);
  }
}
