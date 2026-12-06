import { IsIn, IsOptional, IsDateString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProductStatus } from '@prisma/client';

const STATUSES = Object.values(ProductStatus) as [ProductStatus, ...ProductStatus[]];

export class UpdateProductStatusDto {
  @ApiProperty({ enum: STATUSES })
  @IsIn(STATUSES)
  status!: ProductStatus;

  @ApiPropertyOptional({ description: 'When moving to LIVE without an immediate publish, schedule it' })
  @IsOptional()
  @IsDateString()
  scheduledAt?: string;
}
