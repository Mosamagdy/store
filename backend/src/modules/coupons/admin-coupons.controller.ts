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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { CouponsService } from './coupons.service.js';
import { CreateCouponDto } from './dto/create-coupon.dto.js';
import { UpdateCouponDto } from './dto/update-coupon.dto.js';

@ApiTags('coupons')
@ApiBearerAuth()
@Controller('admin/coupons')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminCouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  @ApiOperation({ summary: 'List all coupons (admin)' })
  list() {
    return this.coupons.listAdmin();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a coupon with redemption count' })
  getOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.coupons.getAdmin(id);
  }

  @Get(':id/redemptions')
  @ApiOperation({ summary: 'Paginated redemptions for a coupon' })
  redemptions(@Param('id', ParseUUIDPipe) id: string, @Query() query: PaginationQueryDto) {
    return this.coupons.redemptions(id, { skip: query.skip, limit: query.limit });
  }

  @Post()
  @ApiOperation({ summary: 'Create a coupon' })
  create(@Body() dto: CreateCouponDto, @CurrentUser() user: AuthenticatedUser) {
    return this.coupons.create(dto, user.id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a coupon (code is immutable)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCouponDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.coupons.update(id, dto, user.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Deactivate a coupon (soft)' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.coupons.deactivate(id, user.id);
  }
}
