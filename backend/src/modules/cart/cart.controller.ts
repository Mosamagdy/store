import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { CartToken } from '../../common/decorators/cart-token.decorator.js';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { CartService } from './cart.service.js';
import { CreateCartItemDto } from './dto/create-cart-item.dto.js';
import { UpdateCartItemDto } from './dto/update-cart-item.dto.js';
import { ApplyCouponDto } from './dto/apply-coupon.dto.js';

/**
 * Cart is available to guests and signed-in users alike: @Public keeps the
 * global guard from blocking, while OptionalJwtAuthGuard attaches `user`
 * when a bearer token is present so the same routes resolve the right cart.
 */
@ApiTags('cart')
@ApiHeader({ name: 'x-cart-token', required: false, description: 'Guest cart identifier' })
@Controller('cart')
@UseGuards(OptionalJwtAuthGuard)
@Public()
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  @ApiOperation({ summary: 'Get the current cart with server-priced totals' })
  getCart(@CurrentUser() user?: AuthenticatedUser, @CartToken() token?: string) {
    return this.cart.getCart(user, token);
  }

  @Post('items')
  @ApiOperation({ summary: 'Add a product to the cart' })
  addItem(@Body() dto: CreateCartItemDto, @CurrentUser() user?: AuthenticatedUser, @CartToken() token?: string) {
    return this.cart.addItem(dto, user, token);
  }

  @Patch('items/:id')
  @ApiOperation({ summary: 'Update quantity or save-for-later flag' })
  updateItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCartItemDto,
    @CurrentUser() user?: AuthenticatedUser,
    @CartToken() token?: string,
  ) {
    return this.cart.updateItem(id, dto, user, token);
  }

  @Delete('items/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove a line from the cart' })
  removeItem(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user?: AuthenticatedUser, @CartToken() token?: string) {
    return this.cart.removeItem(id, user, token);
  }

  @Post('coupon')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Validate and attach a coupon to the cart' })
  applyCoupon(@Body() dto: ApplyCouponDto, @CurrentUser() user?: AuthenticatedUser, @CartToken() token?: string) {
    return this.cart.applyCoupon(dto.code, user, token);
  }

  @Delete('coupon')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Detach the coupon from the cart' })
  removeCoupon(@CurrentUser() user?: AuthenticatedUser, @CartToken() token?: string) {
    return this.cart.removeCoupon(user, token);
  }

  @Post('merge')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Merge a guest cart (X-Cart-Token) into the signed-in cart' })
  merge(@CurrentUser() user?: AuthenticatedUser, @CartToken() token?: string) {
    return this.cart.merge(user, token);
  }

  @Delete()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Empty the cart' })
  clear(@CurrentUser() user?: AuthenticatedUser, @CartToken() token?: string) {
    return this.cart.clear(user, token);
  }
}
