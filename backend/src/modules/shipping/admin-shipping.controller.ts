import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { ShippingService } from './shipping.service.js';
import { UpsertShippingZoneDto } from './dto/upsert-shipping-zone.dto.js';

@ApiTags('shipping')
@ApiBearerAuth()
@Controller('admin/shipping/zones')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Get()
  @ApiOperation({ summary: 'List all zones (admin)' })
  list() {
    return this.shipping.listZonesAdmin();
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Create or update a zone (upsert by code)' })
  upsert(@Body() dto: UpsertShippingZoneDto) {
    return this.shipping.upsertZone(dto.toCreateInput());
  }

  @Delete(':code')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deactivate a zone' })
  remove(@Param('code') code: string) {
    return this.shipping.deleteZone(code);
  }
}
