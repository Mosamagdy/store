import {
  Body,
  Controller,
  Get,
  Header,
  Patch,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES, ADMIN_ONLY_ROLES } from '../../common/constants/admin-roles.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Lang } from '../../common/decorators/lang.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { Lang as LangType } from '../../common/utils/i18n.util.js';
import { OrdersService } from './orders.service.js';
import { AdminListOrdersQueryDto } from './dto/admin-list-orders-query.dto.js';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto.js';
import { UpdateOrderShippingDto } from './dto/update-order-shipping.dto.js';
import { UpdateOrderAddressDto } from './dto/update-order-address.dto.js';

/**
 * Admin order operations. Status changes funnel through OrderStatusService —
 * this controller never writes order.status itself.
 */
@ApiTags('orders')
@ApiBearerAuth()
@Controller('admin/orders')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiOperation({ summary: 'Order table with status/payment/governorate/date filters' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  list(@Query() query: AdminListOrdersQueryDto, @Lang() lang: LangType) {
    return this.orders.listForAdmin(query, lang);
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiOperation({ summary: 'Stream orders as CSV matching current filters' })
  exportCsv(@Query() query: AdminListOrdersQueryDto, @Res() res: Response): void {
    res.setHeader('Content-Disposition', 'attachment; filename="orders-export.csv"');
    void this.orders.streamAdminCsv(query, res);
  }

  @Post('bulk/status')
  @ApiOperation({ summary: 'Apply one status to many orders (best-effort)' })
  bulkStatus(
    @Body() body: { ids: string[]; to: string; note?: string },
    @CurrentUser() user: AuthenticatedUser,
    @Lang() lang: LangType,
  ) {
    return this.orders.bulkUpdateStatus(body.ids ?? [], body.to, user, lang, body.note);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Order detail by id or EX-xxxxx order number' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  detail(@Param('id') id: string, @Lang() lang: LangType) {
    return this.orders.getForAdmin(id, lang);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Move an order through the validated state machine' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Lang() lang: LangType,
  ) {
    return this.orders.updateStatus(id, dto, user.id, lang, user.role);
  }

  @Patch(':id/shipping')
  @ApiOperation({ summary: 'Set carrier + tracking number' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  updateShipping(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderShippingDto,
    @Lang() lang: LangType,
  ) {
    return this.orders.updateShipping(id, dto, lang);
  }

  @Patch(':id/address')
  @ApiOperation({ summary: 'Correct the delivery address before dispatch' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  updateAddress(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderAddressDto,
    @Lang() lang: LangType,
  ) {
    return this.orders.updateAddressByAdmin(id, dto, lang);
  }
}
