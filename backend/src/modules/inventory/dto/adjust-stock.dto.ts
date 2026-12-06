import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, NotEquals } from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class AdjustStockDto {
  @ApiProperty({ description: 'Target product id (uuid)' })
  @IsString()
  productId: string;

  @ApiProperty({ description: 'Signed delta in units (positive = restock, negative = write-off)' })
  @Type(() => Number)
  @IsInt()
  @NotEquals(0)
  delta: number;

  @ApiPropertyOptional({ description: 'Compute result without persisting' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  dryRun?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(280)
  note?: string;
}
