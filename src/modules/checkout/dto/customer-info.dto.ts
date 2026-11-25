import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsPhoneEg } from '../../../common/decorators/is-phone-eg.decorator.js';

/**
 * Guest contact details. When a bearer token is present the server uses the
 * authenticated user instead and these fields are ignored.
 */
export class CustomerInfoDto {
  @ApiPropertyOptional({ example: 'mostafa@example.com' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: 'Mostafa Ali' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: '01012345678' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsPhoneEg()
  phone?: string;
}
