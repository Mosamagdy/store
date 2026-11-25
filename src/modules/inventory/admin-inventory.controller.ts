import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_ONLY_ROLES, ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { InventoryService } from './inventory.service.js';
import { AdjustStockDto } from './dto/adjust-stock.dto.js';
import { ListInventoryQueryDto } from './dto/list-inventory-query.dto.js';
import { ListMovementsQueryDto } from './dto/list-movements-query.dto.js';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('admin/inventory')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminInventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @ApiOperation({ summary: 'List inventory rows with derived stock state' })
  list(@Query() query: ListInventoryQueryDto) {
    return this.inventory.list(query);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Inventory KPIs (out/low/reserved)' })
  summary() {
    return this.inventory.summary();
  }

  @Post('adjust')
  @Roles(...ADMIN_ONLY_ROLES)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Adjust stock (atomic, ledgered). Supports dryRun.' })
  adjust(@Body() dto: AdjustStockDto, @CurrentUser() user: AuthenticatedUser) {
    return this.inventory.adjust(dto, user.id);
  }

  @Get('movements')
  @ApiOperation({ summary: 'Recent stock ledger entries across the catalogue' })
  recentMovements(@Query() query: PaginationQueryDto) {
    return this.inventory.recentMovements(query);
  }

  @Get(':productId/movements')
  @ApiOperation({ summary: 'Stock ledger for a product' })
  movements(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query() query: ListMovementsQueryDto,
  ) {
    return this.inventory.movements(productId, query);
  }
}
