import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { CouponsModule } from '../coupons/coupons.module.js';
import { OffersModule } from '../offers/offers.module.js';
import { CartModule } from '../cart/cart.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { CheckoutService } from './checkout.service.js';
import { CheckoutLineResolverService } from './checkout-line-resolver.service.js';
import { CheckoutCustomerService } from './checkout-customer.service.js';
import { ClaimTokenService } from './claim-token.service.js';
import { CheckoutController } from './checkout.controller.js';

/** Checkout orchestrates pricing → order → stock → coupon/offer in one transaction. */
@Module({
  imports: [
    AuthModule,
    PricingModule,
    InventoryModule,
    CouponsModule,
    OffersModule,
    CartModule,
    OrdersModule,
  ],
  controllers: [CheckoutController],
  providers: [
    CheckoutService,
    CheckoutLineResolverService,
    CheckoutCustomerService,
    ClaimTokenService,
  ],
  exports: [CheckoutService],
})
export class CheckoutModule {}
