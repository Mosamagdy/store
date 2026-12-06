import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { placeOrderThrottleKey } from '../../common/throttling/throttle-keys.util.js';
import { CurrentUser, Public } from '../../common/decorators/current-user.decorator.js';
import { CartToken } from '../../common/decorators/cart-token.decorator.js';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator.js';
import { Lang } from '../../common/decorators/lang.decorator.js';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { Lang as LangType } from '../../common/utils/i18n.util.js';
import { CheckoutService } from './checkout.service.js';
import { CheckoutPreviewDto } from './dto/checkout-preview.dto.js';
import { PlaceOrderDto } from './dto/place-order.dto.js';

/**
 * Checkout is open to guests and signed-in customers (guest checkout creates a
 * claimable order). A bearer token that fails to resolve is rejected instead of
 * silently degrading a returning customer into a guest order.
 */
@ApiTags('checkout')
@ApiBearerAuth()
@ApiHeader({ name: 'x-cart-token', required: false, description: 'Guest cart identifier' })
@ApiHeader({
  name: 'Idempotency-Key',
  required: true,
  description: 'Required UUID/token for place-order dedupe (8–128 chars)',
})
@Controller('checkout')
@Public()
@UseGuards(OptionalJwtAuthGuard)
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Server-priced checkout preview (cart or express); no writes' })
  preview(
    @Body() dto: CheckoutPreviewDto,
    @CurrentUser() user?: AuthenticatedUser,
    @CartToken() token?: string,
  ) {
    return this.checkout.preview(dto, user, token);
  }

  @Post()
  @Throttle({
    default: { limit: 10, ttl: 60_000, generateKey: placeOrderThrottleKey },
  })
  @ApiOperation({
    summary: 'Place an order; totals are always recalculated server-side',
    description: 'Requires Idempotency-Key header (or body idempotencyKey).',
  })
  place(
    @Body() dto: PlaceOrderDto,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @CartToken() token?: string,
    @IdempotencyKey() idempotencyKey?: string,
    @Headers('authorization') authorization?: string,
    @Lang() lang?: LangType,
  ) {
    // OptionalJwtAuthGuard swallows invalid tokens; an expired session must not
    // silently downgrade a returning customer into an unclaimable guest order.
    if (!user && authorization) {
      throw new UnauthorizedException('Session expired — please sign in again');
    }
    return this.checkout.place(dto, user, token, idempotencyKey, lang ?? 'en');
  }
}
