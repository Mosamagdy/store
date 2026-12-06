import { ApiProperty } from '@nestjs/swagger';
import { IsObject, IsOptional } from 'class-validator';

export class UpdateSettingsDto {
  @ApiProperty({
    description: 'Map of setting key -> JSON value (only whitelisted keys are accepted)',
    example: { 'pricing.vatPercent': 14, 'shipping.freeShippingThresholdCents': 500000 },
    additionalProperties: true,
  })
  @IsObject()
  settings: Record<string, unknown>;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  meta?: Record<string, unknown>;
}
