import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional } from 'class-validator';

const PERIOD_DAYS = [7, 30, 90] as const;
export type DashboardPeriodDays = (typeof PERIOD_DAYS)[number];

export class DashboardQueryDto {
  @ApiPropertyOptional({
    enum: PERIOD_DAYS,
    default: 30,
    description: 'Aggregation window in days',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  // The window is one of three published buckets. Without this the endpoint answered
  // `days=45` happily while its own type, its Swagger enum and its cache key all said
  // 7 | 30 | 90 — a value that cannot be expressed in the contract it advertises.
  @IsIn(PERIOD_DAYS)
  days?: DashboardPeriodDays;
}
