import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DiscountType } from '@prisma/client';

const DISCOUNT_TYPES = Object.values(DiscountType) as [DiscountType, ...DiscountType[]];

export class CreateDiscountDto {
  @ApiProperty({ example: 'Ramadan sale' })
  @IsString()
  @MaxLength(120)
  name!: string;

  @ApiProperty({ enum: DISCOUNT_TYPES })
  @IsIn(DISCOUNT_TYPES)
  type!: DiscountType;

  @ApiProperty({ description: 'PERCENT: 0-100; FIXED: piastres off unit price', example: 1500 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  value!: number;

  @ApiProperty({ example: '2026-10-01T00:00:00Z' })
  @IsDateString()
  startsAt!: string;

  @ApiPropertyOptional({ example: '2026-10-31T23:59:59Z' })
  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'Product ids to attach immediately' })
  @IsOptional()
  @IsUUID('4', { each: true })
  productIds?: string[];
}
