import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { Prisma } from '@prisma/client';

export class UpsertShippingZoneDto {
  @ApiProperty({ description: 'Governorate code (unique key)' })
  @IsString()
  @MaxLength(32)
  code: string;

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  nameAr: string;

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  nameEn: string;

  @ApiProperty({ description: 'Flat shipping cost in integer piastres' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  shippingCostCents: number;

  @ApiPropertyOptional({ description: 'Free shipping when post-discount subtotal reaches this (piastres)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  freeOverCents?: number;

  @ApiPropertyOptional({ default: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  etaMinDays?: number;

  @ApiPropertyOptional({ default: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  etaMaxDays?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  isActive?: boolean;

  toCreateInput(): Prisma.ShippingZoneUncheckedCreateInput {
    return {
      code: this.code,
      nameAr: this.nameAr,
      nameEn: this.nameEn,
      shippingCostCents: this.shippingCostCents,
      freeOverCents: this.freeOverCents ?? null,
      etaMinDays: this.etaMinDays ?? 2,
      etaMaxDays: this.etaMaxDays ?? 5,
      isActive: this.isActive ?? true,
    };
  }
}
