import { Type } from 'class-transformer';
import {
  IsBooleanString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  IsUUID,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

const SORTS = ['newest', 'price_asc', 'price_desc', 'rating', 'popular'] as const;
export type ProductSort = (typeof SORTS)[number];

/** Public catalogue filters. Prices are integer piastres. */
export class ListProductsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SORTS, default: 'newest' })
  @IsOptional()
  @IsIn(SORTS)
  sort?: ProductSort;

  @ApiPropertyOptional({ description: 'Filter by category slug' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @ApiPropertyOptional({ description: 'Filter by category id (uuid)' })
  @IsOptional()
  @IsUUID('4')
  categoryId?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({ description: 'Only featured products', example: 'true' })
  @IsOptional()
  @IsBooleanString()
  featured?: string;

  @ApiPropertyOptional({ description: 'Only promo products', example: 'true' })
  @IsOptional()
  @IsBooleanString()
  promo?: string;

  @ApiPropertyOptional({ description: 'Only products with available stock > 0', example: 'true' })
  @IsOptional()
  @IsBooleanString()
  inStock?: string;

  @ApiPropertyOptional({ description: 'Search name/sku/brand/description' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}
