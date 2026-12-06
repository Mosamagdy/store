import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { ShippingAddressDto } from './shipping-address.dto.js';
import { CustomerInfoDto } from './customer-info.dto.js';

/** Explicit line for express checkout: SKU is the stable public identifier. */
export class CheckoutItemDto {
  @ApiProperty({ example: 'EXIR-SERUM-001' })
  @IsString()
  @MaxLength(40)
  sku!: string;

  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;
}

/**
 * Shared body for POST /checkout/preview and POST /checkout.
 * Items present  → express checkout (cart ignored).
 * Items absent   → the caller's server-side cart is the source of truth.
 */
export class CheckoutPreviewDto {
  @ApiPropertyOptional({ type: [CheckoutItemDto], description: 'Omit to check out the cart' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items?: CheckoutItemDto[];

  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiProperty({ type: ShippingAddressDto })
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress!: ShippingAddressDto;

  @ApiPropertyOptional({ type: CustomerInfoDto, description: 'Required for guest checkout' })
  @IsOptional()
  @ValidateNested()
  @Type(() => CustomerInfoDto)
  customer?: CustomerInfoDto;

  @ApiPropertyOptional({ description: 'Saved address id to snapshot instead of shippingAddress' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  addressId?: string;

  @ApiPropertyOptional({ description: 'Override the coupon attached to the cart' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  couponCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
