import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { Lang } from '../../common/decorators/lang.decorator.js';
import type { Lang as LangType } from '../../common/utils/i18n.util.js';
import { OrdersService } from './orders.service.js';
import { TrackOrderDto } from './dto/track-order.dto.js';

/**
 * Public order tracking for guests. Requires the (order number, email) pair —
 * an order number alone is not a capability — and is throttled against
 * enumeration attempts.
 */
@ApiTags('orders')
@Controller('orders')
export class OrderTrackingController {
  constructor(private readonly orders: OrdersService) {}

  @Public()
  @Post('track')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Track an order with its number and the buyer email' })
  track(@Body() dto: TrackOrderDto, @Lang() lang: LangType) {
    return this.orders.trackByNumber(dto.orderNumber, dto.email, lang);
  }
}
