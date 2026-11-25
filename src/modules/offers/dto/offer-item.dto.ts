import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/** One rule line of an offer: required item (+ optional gift product / bundle price). */
export class OfferItemDto {
  @ApiPropertyOptional({ description: 'Product id that must be in the cart to trigger the offer' })
  @IsOptional()
  @IsUUID('4')
  requiredProductId?: string;

  @ApiPropertyOptional({ default: 1, description: 'Quantity of the required product needed' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  requiredQuantity?: number;

  @ApiPropertyOptional({ description: 'GIFT offers: product id given for free' })
  @IsOptional()
  @IsUUID('4')
  giftProductId?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  giftQuantity?: number;

  @ApiPropertyOptional({ description: 'BUNDLE_PRICE offers: fixed bundle total in piastres' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  bundlePriceCents?: number;
}
