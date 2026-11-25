import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Lang } from '../../common/decorators/lang.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { Lang as LangType } from '../../common/utils/i18n.util.js';
import { OrdersService } from './orders.service.js';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto.js';
import { UpdateOrderAddressDto } from './dto/update-order-address.dto.js';

/** Customer order self-service. Protected by the global JwtAuthGuard. */
@ApiTags('orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiOperation({ summary: 'My orders (paginated, newest first)' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  list(@Query() query: ListOrdersQueryDto, @CurrentUser() user: AuthenticatedUser, @Lang() lang: LangType) {
    return this.orders.listMine(query, user, lang);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One of my orders (full snapshot)' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @Lang() lang: LangType) {
    return this.orders.getMine(id, user, lang);
  }

  @Get(':id/tracking')
  @ApiOperation({ summary: '3-stage tracking for one of my orders' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  tracking(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @Lang() lang: LangType) {
    return this.orders.trackMine(id, user, lang);
  }

  @Get(':id/payment-status')
  @ApiOperation({ summary: 'Payment + expiry + cancellation availability' })
  paymentStatus(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.orders.paymentStatus(id, user);
  }

  @Post(':id/reorder')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Re-add this order items to the cart (skips unavailable lines)' })
  reorder(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.orders.reorder(id, user);
  }

  @Patch(':id/address')
  @ApiOperation({ summary: 'Correct the delivery address while the order has not shipped' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  updateAddress(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderAddressDto,
    @CurrentUser() user: AuthenticatedUser,
    @Lang() lang: LangType,
  ) {
    return this.orders.updateMyAddress(id, dto, user, lang);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel an awaiting-payment order (releases stock + coupon)' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @Lang() lang: LangType) {
    return this.orders.cancelMine(id, user, lang);
  }
}
