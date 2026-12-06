import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ProductStatus } from '@prisma/client';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

const STATES = ['SAFE', 'LOW', 'CRITICAL', 'DRAFT', 'OUT'] as const;
const SORTABLE = ['availableStock', 'totalStock', 'sku', 'nameEn'] as const;

export class ListInventoryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Partial, case-insensitive match on sku / nameEn / nameAr' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ description: 'Filter by category slug' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string;

  @ApiPropertyOptional({ enum: ProductStatus })
  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;

  @ApiPropertyOptional({ enum: STATES, description: 'Filter by derived stock state' })
  @IsOptional()
  @IsEnum(STATES)
  state?: (typeof STATES)[number];

  @ApiPropertyOptional({ enum: SORTABLE, default: 'availableStock' })
  @IsOptional()
  @IsIn(SORTABLE)
  sortBy?: (typeof SORTABLE)[number];
}
