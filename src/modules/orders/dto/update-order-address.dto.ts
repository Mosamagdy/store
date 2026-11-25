import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsPhoneEg } from '../../../common/decorators/is-phone-eg.decorator.js';

/**
 * Partial address/receiver patch for an order snapshot. Only editable while
 * the order is AWAITING_PAYMENT or PREPARING (enforced in the service).
 */
export class UpdateOrderAddressDto {
  @ApiPropertyOptional({ description: 'Governorate code (must be an active shipping zone)' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  governorateCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(240)
  street?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  building?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(240)
  landmark?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  receiverName?: string;

  @ApiPropertyOptional({ example: '01012345678' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsPhoneEg()
  receiverPhone?: string;
}
