import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Equals, IsOptional, IsString, MaxLength } from 'class-validator';
import { CheckoutPreviewDto } from './checkout-preview.dto.js';

/**
 * Place-order reuses the preview body and adds an explicit agreement marker,
 * so a preview payload can never be replayed as a real order by accident.
 * The Idempotency-Key header is required for safe retries.
 */
export class PlaceOrderDto extends CheckoutPreviewDto {
  @ApiProperty({ example: true, description: 'Must be true; guards against accidental submission' })
  @Equals(true)
  confirm!: boolean;

  @ApiPropertyOptional({
    description: 'Client-supplied idempotency UUID (mirrors Idempotency-Key header if present)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}
