import { IsIn, IsOptional, IsString, MaxLength, IsUUID } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ProductStatus } from '@prisma/client';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

const STATUSES = Object.values(ProductStatus) as [ProductStatus, ...ProductStatus[]];
const STOCK_STATES = ['all', 'out', 'low', 'in'] as const;

/** Admin catalogue table filters (sees every status, incl. DRAFT/ARCHIVED). */
export class AdminListProductsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: ProductStatus;

  @ApiPropertyOptional({ description: 'Category id (uuid)' })
  @IsOptional()
  @IsUUID('4')
  categoryId?: string;

  @ApiPropertyOptional({ enum: STOCK_STATES, default: 'all' })
  @IsOptional()
  @IsIn(STOCK_STATES)
  stockState?: (typeof STOCK_STATES)[number];

  @ApiPropertyOptional({ description: 'Search name/sku/brand' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ description: 'Sort column', enum: ['createdAt', 'nameEn', 'basePriceCents', 'soldCount', 'availableStock'] })
  @IsOptional()
  @IsIn(['createdAt', 'nameEn', 'basePriceCents', 'soldCount', 'availableStock'])
  sortBy?: 'createdAt' | 'nameEn' | 'basePriceCents' | 'soldCount' | 'availableStock';
}
