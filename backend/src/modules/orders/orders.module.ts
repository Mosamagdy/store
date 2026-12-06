import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { CouponsModule } from '../coupons/coupons.module.js';
import { OffersModule } from '../offers/offers.module.js';
import { CartModule } from '../cart/cart.module.js';
import { ShippingModule } from '../shipping/shipping.module.js';
import { OrdersService } from './orders.service.js';
import { OrderFactoryService } from './order-factory.service.js';
import { OrderStatusService } from './order-status.service.js';
import { OrderNumberSequenceService } from './order-number-sequence.service.js';
import { OrdersController } from './orders.controller.js';
import { OrderTrackingController } from './order-tracking.controller.js';
import { AdminOrdersController } from './admin-orders.controller.js';

/**
 * Orders owns the order lifecycle reads + the single status-transition entry
 * point. Checkout depends on this module (factory); payments will call
 * OrderStatusService; nothing here imports checkout or payments. Shipping is
 * imported one-directionally: an address correction has to pass the zone gate
 * that pricing already applies at checkout.
 */
@Module({
  imports: [InventoryModule, CouponsModule, OffersModule, CartModule, ShippingModule],
  controllers: [
    OrdersController,
    OrderTrackingController,
    AdminOrdersController,
  ],
  providers: [
    OrdersService,
    OrderFactoryService,
    OrderStatusService,
    OrderNumberSequenceService,
  ],
  exports: [OrdersService, OrderStatusService, OrderFactoryService],
})
export class OrdersModule {}
