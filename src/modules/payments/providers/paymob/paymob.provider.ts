import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../../../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../../../common/exceptions/error-codes.js';
import { joinUrl, withQuery } from '../../../../common/utils/url.util.js';
import type {
  PaymentProvider,
  StartPaymentInput,
  StartPaymentResult,
} from '../payment-provider.interface.js';
import { buildBillingData } from './paymob-billing.js';
import { PaymobClient } from './paymob.client.js';
import {
  PAYMOB_CURRENCY,
  type PaymobIntentionRequest,
} from './paymob.types.js';

/**
 * Intention lifetime bounds, in seconds.
 *
 * The lower bound exists because a `0` or negative value is what a clock that
 * has already passed the order's expiry produces, and the gateway would reject
 * (or instantly expire) the checkout. The upper bound is the documented maximum
 * and default: 3110400 seconds.
 */
const MIN_EXPIRATION_SECONDS = 60;
const MAX_EXPIRATION_SECONDS = 3_110_400;

/** Path of the HMAC-verified callback, relative to the global API prefix. */
const WEBHOOK_PATH = 'payments/paymob/webhook';

/** Provider id coerced to text, or null when absent. */
function idToString(value: string | number | undefined): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  return null;
}

/**
 * Turns a StartPaymentInput into one Intention API call and the hosted checkout
 * URL that goes with it.
 *
 * Unified Checkout is a single server-to-server step: create the intention, hand
 * the browser the `client_secret` plus the PUBLIC key. There is no auth-token
 * exchange, no session and no payment-link call any more.
 */
@Injectable()
export class PaymobProvider implements PaymentProvider {
  readonly name = 'paymob';
  private readonly logger = new Logger(PaymobProvider.name);

  constructor(
    private readonly client: PaymobClient,
    private readonly config: ConfigService,
  ) {}

  isConfigured(): boolean {
    return this.client.isConfigured();
  }

  async startPayment(
    input: StartPaymentInput,
  ): Promise<StartPaymentResult> {
    if (input.currency !== PAYMOB_CURRENCY) {
      // Fail closed: an unsupported currency must never reach the gateway,
      // because the amount it would hold means something else entirely.
      throw new AppException({
        code: ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE,
        message: `Currency ${input.currency} is not supported by the payment provider`,
        status: HttpStatus.SERVICE_UNAVAILABLE,
      });
    }
    const publicKey = this.client.publicKey;
    const integrationIds = this.client.integrationIds;
    if (integrationIds.length === 0) {
      // Nothing to offer the customer at checkout; say so before a call is made.
      throw new AppException({
        code: ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE,
        message: 'No payment integration is configured (PAYMOB_INTEGRATION_ID)',
        status: HttpStatus.SERVICE_UNAVAILABLE,
      });
    }

    const request: PaymobIntentionRequest = {
      // Integer minor units, taken from the order row — never from the client.
      amount: input.amountCents,
      currency: PAYMOB_CURRENCY,
      payment_methods: integrationIds,
      // One aggregated line. `items` is optional, but when present the amounts
      // have to add up to `amount` exactly or the API answers 406; a single line
      // built from the same number keeps the two in agreement by construction.
      // The documented cap on an item name is 50 characters.
      items: [{ name: input.orderNumber.slice(0, 50), amount: input.amountCents }],
      billing_data: buildBillingData(input.billing),
      // Our Payment row id, echoed back as the callback's merchant order id.
      special_reference: input.paymentId,
      // Fallback correlation channel, in case the callback arrives with the
      // merchant order id empty for this payment method.
      extras: { paymentId: input.paymentId, orderId: input.orderId },
      notification_url: this.notificationUrl(),
      redirection_url: this.redirectionUrl(),
    };
    const expiration = this.expirationSeconds(input.expiresInSeconds);
    if (expiration !== null) request.expiration = expiration;

    const intention = await this.client.createIntention(request);
    if (!intention.client_secret) {
      // Without it the checkout page cannot be opened, so the attempt is
      // reported as failed instead of handing back a link that cannot work.
      this.logger.warn(
        `Paymob intention ${intention.id} came back without a client secret`,
      );
      throw new AppException({
        code: ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE,
        message: 'Payment provider did not return a checkout token',
        status: HttpStatus.BAD_GATEWAY,
      });
    }

    return {
      provider: this.name,
      // Paymob's documented format keeps the trailing slash on the path:
      // `https://accept.paymob.com/unifiedcheckout/?publicKey=…&clientSecret=…`.
      checkoutUrl: withQuery(
        `${joinUrl(this.config.get<string>('paymob.baseUrl') ?? '', 'unifiedcheckout')}/`,
        { publicKey, clientSecret: intention.client_secret },
      ),
      clientSecret: intention.client_secret,
      publicKey,
      providerRef: intention.id,
      // Paymob's order id, which arrives as a number in their own sample; the
      // callback's `obj.order.id` is compared against this as plain text.
      paymobOrderId: idToString(intention.intention_order_id),
    };
  }

  /**
   * `${APP_URL}/${API_PREFIX}/payments/paymob/webhook`, joined slash-safely:
   * `APP_URL` is routinely written with or without a trailing slash, and a
   * doubled one turns the callback into a 404 that looks like "Paymob never
   * called us".
   */
  private notificationUrl(): string {
    const appUrl = this.config.get<string>('app.appUrl') ?? '';
    const apiPrefix = this.config.get<string>('app.apiPrefix') ?? '';
    return joinUrl(appUrl, apiPrefix, WEBHOOK_PATH);
  }

  /** Display-only landing page; carries no payment authority whatsoever. */
  private redirectionUrl(): string {
    const frontendUrl = this.config.get<string>('app.frontendUrl') ?? '';
    return joinUrl(frontendUrl, 'payment/result');
  }

  /** Clamped expiry so the hosted checkout dies when the order does. */
  private expirationSeconds(expiresInSeconds: number | null): number | null {
    if (expiresInSeconds === null || !Number.isFinite(expiresInSeconds)) {
      return null;
    }
    return Math.min(
      MAX_EXPIRATION_SECONDS,
      Math.max(MIN_EXPIRATION_SECONDS, Math.trunc(expiresInSeconds)),
    );
  }
}
