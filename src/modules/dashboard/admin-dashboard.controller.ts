import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { DashboardService } from './dashboard.service.js';
import { DashboardTrendService } from './dashboard-trend.service.js';
import { DashboardFinancialsService } from './dashboard-financials.service.js';
import { DashboardQueryDto } from './dto/dashboard-query.dto.js';
import { FinancialsQueryDto } from './dto/financials-query.dto.js';

@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('admin/dashboard')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminDashboardController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly trend: DashboardTrendService,
    private readonly financials: DashboardFinancialsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'KPI aggregations for the admin dashboard (cached 60s)' })
  stats(@Query() query: DashboardQueryDto) {
    return this.dashboard.getStats(query.days);
  }

  @Get('trend')
  @ApiOperation({
    summary: 'Daily revenue/order series plus a weekday x hour order heatmap',
  })
  trendSeries(@Query() query: DashboardQueryDto) {
    return this.trend.getTrend(query.days ?? 30);
  }

  @Get('financials')
  @ApiOperation({
    summary: 'Money and count aggregates over an explicit date window (SQL, not rows)',
  })
  financialsReport(@Query() query: FinancialsQueryDto) {
    return this.financials.getFinancials(query);
  }
}
