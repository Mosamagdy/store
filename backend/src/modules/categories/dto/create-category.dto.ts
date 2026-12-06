import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateCategoryDto {
  @ApiProperty({ example: 'Serums' })
  @IsString()
  @MaxLength(120)
  nameEn!: string;

  @ApiProperty({ example: 'سيرومات' })
  @IsString()
  @MaxLength(120)
  nameAr!: string;

  @ApiPropertyOptional({ example: 'serums', description: 'Auto-generated from nameEn when omitted' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{0,99}$/, { message: 'slug must be kebab-case (a-z, 0-9, -)' })
  slug?: string;

  @ApiPropertyOptional({ description: 'Absolute URL or upload path' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  image?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
