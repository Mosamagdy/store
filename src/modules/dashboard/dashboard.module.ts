import { Module } from '@nestjs/common';
import { DashboardService } from './dashboard.service.js';
import { DashboardTrendService } from './dashboard-trend.service.js';
import { DashboardFinancialsService } from './dashboard-financials.service.js';
import { AdminDashboardController } from './admin-dashboard.controller.js';

@Module({
  controllers: [AdminDashboardController],
  providers: [DashboardService, DashboardTrendService, DashboardFinancialsService],
})
export class DashboardModule {}
