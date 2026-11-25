import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsPhoneEg } from '../../../common/decorators/is-phone-eg.decorator.js';

export class CreateAddressDto {
  @ApiPropertyOptional({ example: 'Home' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  label?: string;

  @ApiProperty({ example: 'Mostafa Ali' })
  @IsString()
  @MaxLength(120)
  receiverName!: string;

  @ApiProperty({ example: '01012345678' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsPhoneEg()
  phone!: string;

  @ApiProperty({ example: 'Cairo' })
  @IsString()
  @MaxLength(80)
  governorate!: string;

  @ApiPropertyOptional({ example: 'New Cairo' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @ApiProperty({ example: '9th Street, Fifth Region' })
  @IsString()
  @MaxLength(240)
  street!: string;

  @ApiPropertyOptional({ example: 'Building 12, Apt 3' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  building?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
