import { Module } from '@nestjs/common';
import { DiscountResolverService } from './discount-resolver.service.js';
import { DiscountsService } from './discounts.service.js';
import { DiscountsController } from './discounts.controller.js';
import { AdminDiscountsController } from './admin-discounts.controller.js';

@Module({
  controllers: [DiscountsController, AdminDiscountsController],
  providers: [DiscountResolverService, DiscountsService],
  exports: [DiscountResolverService, DiscountsService],
})
export class DiscountsModule {}
