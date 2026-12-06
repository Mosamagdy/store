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
  Matches,
  Max,
  Min,
  IsUUID,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CouponType } from '@prisma/client';

const COUPON_TYPES = Object.values(CouponType) as [CouponType, ...CouponType[]];

export class CreateCouponDto {
  @ApiProperty({ example: 'WELCOME10', description: 'Allowed: A-Z and 0-9, 3-32 chars' })
  @IsString()
  @Matches(/^[A-Z0-9]{3,32}$/, { message: 'code must be 3-32 chars, A-Z/0-9 only' })
  code!: string;

  @ApiProperty({ enum: COUPON_TYPES })
  @IsIn(COUPON_TYPES)
  type!: CouponType;

  @ApiProperty({ description: 'PERCENT: 0-100; FIXED: piastres; FREE_SHIPPING: ignored (0)' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  value!: number;

  @ApiPropertyOptional({ description: 'Cap for PERCENT coupons (piastres)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxDiscountCents?: number;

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

  @ApiPropertyOptional({ description: 'Total redemptions allowed across all users' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  usageLimit?: number;

  @ApiPropertyOptional({ default: 1, description: 'Redemptions allowed per user' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  perUserLimit?: number;

  @ApiPropertyOptional({ description: 'Minimum eligible subtotal in piastres' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minSubtotalCents?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  firstOrderOnly?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'Category scope (uuids); omit = all' })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  @ArrayMaxSize(200)
  categoryIds?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Product scope (uuids); omit = all' })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  @ArrayMaxSize(500)
  productIds?: string[];
}
