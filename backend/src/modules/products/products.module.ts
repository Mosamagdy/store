import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller.js';
import { AdminProductsController } from './admin-products.controller.js';
import { ProductsService } from './products.service.js';
import { AdminProductsService } from './admin-products.service.js';
import { ProductPricingResolver } from './product-pricing.resolver.js';
import { ProductImagesService } from './product-images.service.js';
import { DiscountsModule } from '../discounts/discounts.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';

@Module({
  imports: [DiscountsModule, InventoryModule],
  controllers: [ProductsController, AdminProductsController],
  providers: [ProductsService, AdminProductsService, ProductPricingResolver, ProductImagesService],
  exports: [ProductsService, ProductPricingResolver],
})
export class ProductsModule {}
