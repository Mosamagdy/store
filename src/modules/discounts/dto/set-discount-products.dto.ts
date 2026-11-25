import { IsArray, IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/** Replaces the full product set of a discount (idempotent by id). */
export class SetDiscountProductsDto {
  @ApiProperty({ type: [String], description: 'Complete list of product ids for this discount' })
  @IsArray()
  @IsUUID('4', { each: true })
  productIds!: string[];
}
