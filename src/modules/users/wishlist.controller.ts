import { Controller, Delete, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Lang } from '../../common/decorators/lang.decorator.js';
import type { Lang as LangType } from '../../common/utils/i18n.util.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { WishlistService } from './wishlist.service.js';

@ApiTags('wishlist')
@ApiBearerAuth()
@Controller('me/wishlist')
export class WishlistController {
  constructor(private readonly wishlist: WishlistService) {}

  @Get()
  @ApiOperation({ summary: 'Wishlist with live prices' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  list(@CurrentUser() user: AuthenticatedUser, @Lang() lang: LangType) {
    return this.wishlist.list(user, lang);
  }

  @Post(':productId')
  @ApiOperation({ summary: 'Save a product to the wishlist' })
  add(@CurrentUser() user: AuthenticatedUser, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.wishlist.add(user, productId);
  }

  @Delete(':productId')
  @ApiOperation({ summary: 'Remove a product from the wishlist' })
  remove(@CurrentUser() user: AuthenticatedUser, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.wishlist.remove(user, productId);
  }
}
