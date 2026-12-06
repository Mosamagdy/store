import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { DiscountsService } from './discounts.service.js';
import { ListDiscountProductsQueryDto } from './dto/list-discount-products-query.dto.js';

@ApiTags('discounts')
@Controller('discounts')
export class DiscountsController {
  constructor(private readonly discounts: DiscountsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List currently live discount campaigns' })
  list() {
    return this.discounts.listPublic();
  }

  @Public()
  @Get('products')
  @ApiOperation({ summary: 'Products on sale, best discount per product' })
  products(@Query() query: ListDiscountProductsQueryDto) {
    return this.discounts.discountedProducts({
      skip: query.skip,
      limit: query.limit,
      discountId: query.discountId,
    });
  }
}
