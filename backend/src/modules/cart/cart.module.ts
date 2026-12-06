import { Module } from '@nestjs/common';
import { CartIdentityService } from './cart-identity.service.js';
import { CartService } from './cart.service.js';
import { CartController } from './cart.controller.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { CouponsModule } from '../coupons/coupons.module.js';

@Module({
  imports: [PricingModule, CouponsModule],
  controllers: [CartController],
  providers: [CartIdentityService, CartService],
  exports: [CartService, CartIdentityService],
})
export class CartModule {}
