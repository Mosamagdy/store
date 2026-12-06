import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ProductsModule } from '../products/products.module.js';
import { UsersService } from './users.service.js';
import { AddressesService } from './addresses.service.js';
import { WishlistService } from './wishlist.service.js';
import { UsersController } from './users.controller.js';
import { AddressesController } from './addresses.controller.js';
import { WishlistController } from './wishlist.controller.js';

@Module({
  imports: [AuthModule, ProductsModule],
  controllers: [UsersController, AddressesController, WishlistController],
  providers: [UsersService, AddressesService, WishlistService],
  exports: [UsersService],
})
export class UsersModule {}
