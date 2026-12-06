import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsService } from './payments.service.js';
import { PaymentsController } from './payments.controller.js';
import { PaymobClient } from './providers/paymob/paymob.client.js';
import { PaymobProvider } from './providers/paymob/paymob.provider.js';
import { MockPaymentProvider } from './providers/mock/mock-payment.provider.js';
import { PaymobHmacService } from './providers/paymob/paymob-hmac.service.js';

/**
 * Payments depends on orders (status transitions) only. Checkout no longer
 * reaches in here at all: an intention is started through the payments route,
 * which keeps the dependency graph one-directional.
 */
@Module({
  imports: [OrdersModule, AuthModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, PaymobClient, PaymobProvider, MockPaymentProvider, PaymobHmacService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
