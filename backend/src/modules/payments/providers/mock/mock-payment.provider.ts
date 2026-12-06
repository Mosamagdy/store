import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type {
  PaymentProvider,
  StartPaymentInput,
  StartPaymentResult,
} from '../payment-provider.interface.js';

/**
 * Local test double for an online-payment gateway.
 *
 * It exists so the *whole* payment lifecycle (intention → checkout URL →
 * pending payment row → webhook confirmation → order transition → stock
 * dispatch) can be exercised where no real gateway credentials are
 * configured. It performs NO network I/O, accepts no card data, and never
 * touches money: what it simulates is only the provider's "here is a checkout
 * link" reply. Settlement truth still comes exclusively through the normal
 * HMAC-verified webhook route in PaymentsService — this class cannot mark
 * anything paid.
 *
 * Activation is deliberately impossible in production: `PAYMENT_PROVIDER=mock`
 * is honoured only while the process is neither NODE_ENV=production nor
 * IS_PROD=true, so a mis-set variable on a real deployment fails closed to the
 * Paymob provider (which then reports NOT_STARTED without credentials).
 */
@Injectable()
export class MockPaymentProvider implements PaymentProvider, OnModuleInit {
  readonly name = 'mock';
  private readonly logger = new Logger(MockPaymentProvider.name);

  constructor(private readonly config: ConfigService) {}

  isEnabled(): boolean {
    if (this.config.get<string>('payments.provider') !== 'mock') return false;
    const nodeEnv = this.config.get<string>('app.nodeEnv');
    if (nodeEnv === 'production') return false;
    // isProd is coerced to a real boolean in configuration.ts; check it too so
    // an explicit production marker on a development NODE_ENV still blocks us.
    if (this.config.get<boolean>('app.isProd') === true) return false;
    return true;
  }

  isConfigured(): boolean {
    return this.isEnabled();
  }

  onModuleInit(): void {
    if (this.isEnabled()) {
      this.logger.warn(
        'MOCK payment provider is ACTIVE (PAYMENT_PROVIDER=mock). No real gateway is contacted. Never enable this in production.',
      );
    }
  }

  async startPayment(input: StartPaymentInput): Promise<StartPaymentResult> {
    if (!this.isEnabled()) {
      throw new Error('Mock payment provider is not enabled in this environment');
    }
    const frontendUrl = this.config.get<string>('app.frontendUrl') ?? 'http://localhost:5173';
    const url = new URL('/mock-checkout', frontendUrl);
    url.searchParams.set('order', input.orderId);
    url.searchParams.set('amount', String(input.amountCents));
    this.logger.warn(
      `Mock checkout created for order ${input.orderNumber} (${input.amountCents} ${input.currency})`,
    );
    return {
      provider: this.name,
      checkoutUrl: url.toString(),
      // The double has no browser-side token: the shape stays identical so the
      // route returns the same fields either way, with nulls where the mock
      // genuinely has nothing to hand out.
      clientSecret: null,
      publicKey: null,
      providerRef: `mock_${randomUUID()}`,
      paymobOrderId: null,
    };
  }
}
