import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  paymentCreateThrottleKey,
  paymentStatusThrottleKey,
} from '../../common/throttling/throttle-keys.util.js';
import {
  CurrentUser,
  Public,
} from '../../common/decorators/current-user.decorator.js';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import {
  PaymentsService,
  type CreatePaymentOutcome,
  type GuestPaymentProof,
  type WebhookResult,
} from './payments.service.js';
import { CreatePaymobPaymentDto } from './dto/create-paymob-payment.dto.js';
import { PaymobTransactionCallbackDto } from './dto/paymob-webhook.dto.js';
import type { PaymobTransactionCallback } from './providers/paymob/paymob.types.js';

/**
 * Provider-facing routes for Unified Checkout.
 *
 * The callback authenticates itself with the HMAC that travels as a `hmac`
 * QUERY parameter on the delivery URL (not in the body), computed over the
 * documented transaction field values — never over the browser's word. The
 * customer's landing page is display-only: nothing marks an order paid except
 * the verified callback.
 */
@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('paymob/create')
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  // Guests + auth: keep this low so claim-token / email probing stays expensive.
  @Throttle({
    default: {
      limit: 5,
      ttl: 60_000,
      generateKey: paymentCreateThrottleKey,
    },
  })
  @ApiOperation({
    summary:
      'Create a Paymob intention (JWT owner, or guest accessToken/claimToken; contact proof guest-only)',
  })
  @ApiBody({ type: CreatePaymobPaymentDto })
  create(
    @Body() dto: CreatePaymobPaymentDto,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<CreatePaymentOutcome> {
    const proof: GuestPaymentProof = {
      accessToken: dto.accessToken,
      claimToken: dto.claimToken,
      orderNumber: dto.orderNumber,
      email: dto.email,
      phone: dto.phone,
    };
    return this.payments.createPayment(dto.orderId, user, proof);
  }

  @Post('paymob/webhook')
  @Public()
  // Paymob retries a delivery it does not acknowledge, and the retries arrive
  // burstily. Rate limiting this route turns a retry into a 429 that the gateway
  // reads as a failing merchant, so the HMAC — not the throttle — is the gate.
  @SkipThrottle()
  // Acknowledged with 200, not Nest's default 201 for POST: this route creates
  // nothing for the caller, and gateways compare the status code literally —
  // anything other than 200 makes them retry a delivery that already succeeded.
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Paymob Transaction Processed callback (HMAC-verified)',
  })
  @ApiQuery({
    name: 'hmac',
    required: false,
    description: 'Signature appended to the notification URL by Paymob',
  })
  @ApiBody({ type: PaymobTransactionCallbackDto })
  paymobWebhook(
    @Req() req: Request,
    @Query('hmac') hmac?: string,
  ): Promise<WebhookResult> {
    // Deliberately no @Body(dto): the callback carries dozens of fields we do not
    // model, and the strict global ValidationPipe would reject the delivery as
    // malformed before the signature was ever checked. Trust comes from the HMAC
    // alone; everything here is read defensively.
    const callback = (req.body ?? {}) as PaymobTransactionCallback;
    return this.payments.handlePaymobWebhook(hmac, callback);
  }

  @Get('paymob/status/:orderId')
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth()
  // Per-IP + per-order, fail-closed — status is display-only but still an oracle surface.
  @Throttle({
    default: {
      limit: 20,
      ttl: 60_000,
      generateKey: paymentStatusThrottleKey,
    },
  })
  @ApiOperation({
    summary:
      'Payment state (display only — never trust redirect). JWT owner or guest accessToken.',
  })
  @ApiQuery({ name: 'accessToken', required: false })
  @ApiQuery({ name: 'claimToken', required: false })
  @ApiQuery({ name: 'orderNumber', required: false })
  @ApiQuery({ name: 'email', required: false })
  @ApiQuery({ name: 'phone', required: false })
  status(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() user?: AuthenticatedUser,
    @Query('accessToken') accessToken?: string,
    @Query('claimToken') claimToken?: string,
    @Query('orderNumber') orderNumber?: string,
    @Query('email') email?: string,
    @Query('phone') phone?: string,
  ): Promise<Record<string, unknown>> {
    return this.payments.paymentStatus(orderId, user, {
      accessToken,
      claimToken,
      orderNumber,
      email,
      phone,
    });
  }
}
