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
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { DiscountsService } from './discounts.service.js';
import { CreateDiscountDto } from './dto/create-discount.dto.js';
import { UpdateDiscountDto } from './dto/update-discount.dto.js';
import { SetDiscountProductsDto } from './dto/set-discount-products.dto.js';

@ApiTags('discounts')
@ApiBearerAuth()
@Controller('admin/discounts')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminDiscountsController {
  constructor(private readonly discounts: DiscountsService) {}

  @Get()
  @ApiOperation({ summary: 'List all discount campaigns (admin)' })
  list() {
    return this.discounts.listAdmin();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a discount campaign with its product ids' })
  getOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.discounts.getOne(id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a discount campaign (+ optional product ids)' })
  create(@Body() dto: CreateDiscountDto, @CurrentUser() user: AuthenticatedUser) {
    return this.discounts.create(dto, user.id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a discount campaign' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDiscountDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.discounts.update(id, dto, user.id);
  }

  @Put(':id/products')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Replace the full product set of a discount' })
  setProducts(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetDiscountProductsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.discounts.setProducts(id, dto.productIds, user.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Deactivate a discount campaign (soft)' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.discounts.deactivate(id, user.id);
  }
}
