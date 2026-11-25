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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_ONLY_ROLES, ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { AdminProductsService } from './admin-products.service.js';
import { AdminListProductsQueryDto } from './dto/admin-list-products-query.dto.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { UpdateProductStatusDto } from './dto/update-product-status.dto.js';
import { SetProductPromoDto } from './dto/set-product-promo.dto.js';
import { BulkProductsActionDto } from './dto/bulk-products-action.dto.js';
import { ReorderImagesDto } from './dto/reorder-images.dto.js';

@ApiTags('products')
@ApiBearerAuth()
@Controller('admin/products')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminProductsController {
  constructor(private readonly products: AdminProductsService) {}

  @Get()
  @ApiOperation({ summary: 'Product table (all statuses, stock filters)' })
  list(@Query() query: AdminListProductsQueryDto) {
    return this.products.list(query);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Catalogue-wide counts for the products page KPI cards' })
  stats() {
    return this.products.stats();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one product (admin view)' })
  getOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.getOne(id);
  }

  @Post()
  @Roles(...ADMIN_ONLY_ROLES)
  @ApiOperation({
    summary: 'Create a product (ADMIN only — includes price; DRAFT unless status given)',
  })
  create(@Body() dto: CreateProductDto, @CurrentUser() user: AuthenticatedUser) {
    return this.products.create(dto, user.id);
  }

  @Patch(':id')
  @Roles(...ADMIN_ONLY_ROLES)
  @ApiOperation({ summary: 'Update a product (sku immutable)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.products.update(id, dto, user.id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Change product status (publish/schedule/archive)' })
  setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.products.setStatus(id, dto.status, user.id, dto.scheduledAt);
  }

  @Patch(':id/promo')
  @ApiOperation({ summary: 'Toggle promo/featured flags' })
  setPromo(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetProductPromoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.products.setPromo(id, dto, user.id);
  }

  @Post(':id/duplicate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Clone a product into a new DRAFT (stock not copied)' })
  duplicate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.products.duplicate(id, user.id);
  }

  @Post('bulk')
  @Roles(...ADMIN_ONLY_ROLES)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Bulk status/feature actions' })
  bulk(@Body() dto: BulkProductsActionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.products.bulk(dto.ids, dto.action, user.id);
  }

  @Put(':id/images/reorder')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reorder product images (first becomes primary)' })
  reorderImages(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReorderImagesDto,
  ) {
    return this.products.reorderImages(id, dto.imageIds);
  }

  @Patch(':id/images/:imageId/primary')
  @ApiOperation({ summary: 'Set an image as primary' })
  setPrimaryImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.products.setPrimaryImage(id, imageId);
  }

  @Delete(':id')
  @Roles(...ADMIN_ONLY_ROLES)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Soft-delete a product (default). Pass ?purge=true to hard-delete a DRAFT with no history.',
  })
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('purge') purge?: string,
  ) {
    return this.products.delete(id, user.id, {
      purge: purge === 'true' || purge === '1',
    });
  }

  @Patch(':id/primary-image')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Quickly set or replace the primary image for a product' })
  setQuickPrimaryImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { imageUrl: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.products.setQuickPrimaryImage(id, body.imageUrl, user.id);
  }

  @Delete(':id/images/:imageId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a product image' })
  removeImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.products.removeImage(id, imageId);
  }
}
