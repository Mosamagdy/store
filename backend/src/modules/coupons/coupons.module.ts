import { Module } from '@nestjs/common';
import { CouponsService } from './coupons.service.js';
import { CouponRedemptionService } from './coupon-redemption.service.js';
import { AdminCouponsController } from './admin-coupons.controller.js';

@Module({
  controllers: [AdminCouponsController],
  providers: [CouponsService, CouponRedemptionService],
  exports: [CouponsService, CouponRedemptionService],
})
export class CouponsModule {}
