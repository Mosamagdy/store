import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Admin shipping details patch. */
export class UpdateOrderShippingDto {
  @ApiProperty({ example: 'Aramex' })
  @IsString()
  @MaxLength(80)
  carrier!: string;

  @ApiPropertyOptional({ example: 'ARX-99887766' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  trackingNumber?: string;
}
