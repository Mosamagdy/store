import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus } from '@prisma/client';

/**
 * Admin status change. `carrier` is required by the service when shipping an
 * order that has none set yet; `expectedFrom` enables optimistic concurrency
 * from the admin UI (rejects if the row moved since it was rendered).
 */
export class UpdateOrderStatusDto {
  @ApiProperty({ enum: OrderStatus })
  @IsEnum(OrderStatus)
  to!: OrderStatus;

  @ApiPropertyOptional({ description: 'Reject with 409 unless the order is currently in this status' })
  @IsOptional()
  @IsEnum(OrderStatus)
  expectedFrom?: OrderStatus;

  @ApiPropertyOptional({ description: 'History note (or cancel reason when cancelling)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ description: 'Reason stored on the order when cancelling' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  cancelReason?: string;

  @ApiPropertyOptional({ description: 'Set/replace carrier as part of moving to SHIPPING' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  carrier?: string;

  @ApiPropertyOptional({ description: 'Set/replace tracking number as part of shipping' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  trackingNumber?: string;
}
