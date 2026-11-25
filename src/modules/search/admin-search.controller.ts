import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { SearchService } from './search.service.js';
import { SearchQueryDto } from './dto/search-query.dto.js';

@ApiTags('search')
@ApiBearerAuth()
@Controller('admin/search')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminSearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 10_000 } })
  @ApiOperation({
    summary: 'Global header search across products, categories, customers and orders',
  })
  globalSearch(@Query() query: SearchQueryDto) {
    return this.searchService.search(query);
  }
}
