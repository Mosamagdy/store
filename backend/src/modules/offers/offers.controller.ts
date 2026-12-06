import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { Lang } from '../../common/decorators/lang.decorator.js';
import type { Lang as LangType } from '../../common/utils/i18n.util.js';
import { OffersService } from './offers.service.js';

@ApiTags('offers')
@Controller('offers')
export class OffersController {
  constructor(private readonly offers: OffersService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List currently live offers' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  list(@Lang() lang: LangType) {
    return this.offers.listPublic(lang);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Get one live offer by id' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  getOne(@Param('id', ParseUUIDPipe) id: string, @Lang() lang: LangType) {
    return this.offers.getPublic(id, lang);
  }
}
