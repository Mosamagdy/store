import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { Lang } from '../../common/decorators/lang.decorator.js';
import { ShippingService } from './shipping.service.js';

@ApiTags('shipping')
@Controller('shipping')
export class ShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Public()
  @Get('zones')
  @ApiOperation({ summary: 'List active shipping zones (governorates)' })
  zones(@Lang() lang: 'ar' | 'en') {
    return this.shipping.listActiveZones(lang);
  }
}
