import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Shipping address captured at checkout and snapshotted onto the order. */
export class ShippingAddressDto {
  @ApiProperty({ description: 'Governorate code (must match a shipping zone)', example: 'CAI' })
  @IsString()
  @MaxLength(20)
  governorateCode!: string;

  @ApiProperty({ example: 'New Cairo' })
  @IsString()
  @MaxLength(80)
  city!: string;

  @ApiProperty({ example: '9th Street, Fifth Region' })
  @IsString()
  @MaxLength(240)
  street!: string;

  @ApiPropertyOptional({ example: 'Building 12, Apt 3' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  building?: string;

  @ApiPropertyOptional({ example: 'Landmark: next to the mosque' })
  @IsOptional()
  @IsString()
  @MaxLength(240)
  landmark?: string;
}
