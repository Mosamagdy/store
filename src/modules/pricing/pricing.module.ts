import { Module } from '@nestjs/common';
import { PricingService } from './pricing.service.js';
import { DiscountsModule } from '../discounts/discounts.module.js';
import { OffersModule } from '../offers/offers.module.js';
import { CouponsModule } from '../coupons/coupons.module.js';
import { ShippingModule } from '../shipping/shipping.module.js';

/**
 * PricingModule owns the single source of truth for money math.
 * Cart, checkout and orders all import this module — none of them
 * re-implement pricing or trust client-supplied totals.
 */
@Module({
  imports: [DiscountsModule, OffersModule, CouponsModule, ShippingModule],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
