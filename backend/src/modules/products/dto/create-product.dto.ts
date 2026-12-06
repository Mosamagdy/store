import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProductStatus } from '@prisma/client';
import { ProductDetailsDto } from './product-details.dto.js';

const STATUSES = Object.values(ProductStatus) as [ProductStatus, ...ProductStatus[]];

export class ProductImageInputDto {
  @ApiProperty()
  @IsString()
  @MaxLength(500)
  url!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  alt?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

/**
 * Stock can be initialized/updated here; totalStock/availableStock/
 * reservedStock maintain invariants enforced by SQL CHECK constraints.
 */
export class CreateProductDto {
  @ApiPropertyOptional({ description: 'Available stock quantity', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  availableStock?: number;
  @ApiProperty({ example: 'EXIR-SERUM-001' })
  @IsString()
  @Matches(/^[A-Z0-9-]{3,40}$/, { message: 'sku must be A-Z/0-9/-, 3-40 chars' })
  sku!: string;

  @ApiPropertyOptional({ description: 'Auto-generated from nameEn when omitted' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{0,99}$/)
  slug?: string;

  @ApiProperty({ example: 'Vitamin C Serum 10%' })
  @IsString()
  @MaxLength(200)
  nameEn!: string;

  @ApiProperty({ example: 'سيروم فيتامين سي ١٠٪' })
  @IsString()
  @MaxLength(200)
  nameAr!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  descriptionEn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  descriptionAr?: string;

  @ApiProperty({ description: 'Category id (uuid)' })
  @IsUUID('4')
  categoryId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  brand?: string;

  @ApiProperty({ description: 'Integer piastres', example: 25000 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  basePriceCents!: number;

  @ApiPropertyOptional({ description: '"Was" price for strikethrough (piastres)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  compareAtPriceCents?: number;

  @ApiPropertyOptional({ default: 'EGP' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional({ enum: STATUSES, default: ProductStatus.DRAFT })
  @IsOptional()
  @IsIn(STATUSES)
  status?: ProductStatus;

  @ApiPropertyOptional({ description: 'Publish time when status=LIVE and scheduling' })
  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @ApiPropertyOptional({ description: 'Max units per order (null = unlimited)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  perOrderLimit?: number;

  @ApiPropertyOptional({ description: 'Weight in grams' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  weightGrams?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  ageRange?: string;

  @ApiPropertyOptional({ description: 'Below this available stock the item is "low"' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  lowStockThreshold?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPromo?: boolean;

  @ApiPropertyOptional({ type: [ProductImageInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ProductImageInputDto)
  images?: ProductImageInputDto[];

  @ApiPropertyOptional({ type: () => ProductDetailsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ProductDetailsDto)
  details?: ProductDetailsDto;
}
