import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OfferType } from '@prisma/client';
import { OfferItemDto } from './offer-item.dto.js';

const OFFER_TYPES = Object.values(OfferType) as [OfferType, ...OfferType[]];

export class CreateOfferDto {
  @ApiProperty({ example: 'Buy 2 serums, get a cleanser free' })
  @IsString()
  @MaxLength(160)
  name!: string;

  @ApiProperty({ enum: OFFER_TYPES })
  @IsIn(OFFER_TYPES)
  type!: OfferType;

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

  @ApiPropertyOptional({ default: 0, description: 'Higher priority wins when offers overlap' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  priority?: number;

  @ApiPropertyOptional({ description: 'Global cap on orders that may use this offer' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxUses?: number;

  @ApiProperty({ type: [OfferItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OfferItemDto)
  items!: OfferItemDto[];
}
